<#
.SYNOPSIS
  Samples Android Chrome total PSS memory over USB (`adb`) during a BriefReady Device Check run.
.EXAMPLE
  powershell -ExecutionPolicy Bypass -File scripts\phone-ram.ps1 -Phone redmi-12 -Settings round2
#>
param(
  [Parameter(Mandatory = $true)]
  [ValidatePattern('^[a-zA-Z0-9._-]+$')]
  [string]$Phone,

  [Parameter(Mandatory = $true)]
  [ValidateSet('round2', 'round3')]
  [string]$Settings,

  [int]$IntervalSec = 2,
  [string]$OutDir = 'gates/finals/phones'
)

$ErrorActionPreference = 'Stop'

$adbCmd = Get-Command adb -ErrorAction SilentlyContinue
if (-not $adbCmd) {
  Write-Error 'adb not found in PATH. Install Android Platform-Tools and enable USB debugging on the phone.'
  exit 1
}

$devices = & adb devices | Select-String -Pattern '\s+device$'
if (-not $devices) {
  Write-Error 'No authorized Android device detected via adb devices. Unlock phone and accept USB debugging prompt.'
  exit 1
}

New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
$csvPath = Join-Path $OutDir "$Phone-$Settings-ram.csv"
"timestamp_iso,elapsed_s,total_pss_kb,total_pss_mb,process_count" | Set-Content -Path $csvPath -Encoding UTF8

Write-Host "Recording Chrome TOTAL PSS every ${IntervalSec}s -> $csvPath"
Write-Host "Start the Device Check in Chrome on your phone now. Press Ctrl+C when finished."

$sw = [System.Diagnostics.Stopwatch]::StartNew()
$peakKb = 0

try {
  while ($true) {
    $raw = & adb shell dumpsys meminfo com.android.chrome 2>$null
    $matches = $raw | Select-String -Pattern 'TOTAL PSS:\s+(\d+)'
    $sumKb = 0
    $procCount = 0
    foreach ($m in $matches) {
      $val = [int]$m.Matches[0].Groups[1].Value
      $sumKb += $val
      $procCount += 1
    }
    $iso = (Get-Date).ToString('o')
    $elapsed = [Math]::Round($sw.Elapsed.TotalSeconds, 1)
    $mb = [Math]::Round($sumKb / 1024, 2)
    if ($sumKb -gt $peakKb) { $peakKb = $sumKb }
    "$iso,$elapsed,$sumKb,$mb,$procCount" | Add-Content -Path $csvPath -Encoding UTF8
    Write-Host ("[{0,6:N1}s] Chrome PSS: {1,7:N1} MB ({2} processes)" -f $elapsed, $mb, $procCount)
    Start-Sleep -Seconds $IntervalSec
  }
} finally {
  $peakMb = [Math]::Round($peakKb / 1024, 2)
  Write-Host "`nStopped. Peak Chrome TOTAL PSS: $peakMb MB ($peakKb KB). Saved to $csvPath"
}
