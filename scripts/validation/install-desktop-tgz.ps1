<#
.SYNOPSIS
Cold-install the packaged guide plugins into the desktop profile from a dist snapshot.

.DESCRIPTION
Replaces the current `link:` dependencies with the 7 packaged tgz files, using the
official profile lock and pnpm through `dsh plugin add`. DSH must be closed first.

Safety:
- refuses to run while "DeepSeek Harness" is running (override with -Force);
- backs up the profile's four files and writes a receipt next to the backup;
- copies the tgz into `<profile>\.guide-manager\package-cache\<sha256>.tgz` first,
  so the stored `file:` specs stay ASCII and survive a temp cleanup;
- detaches existing `link:` junctions with `cmd rmdir` before pnpm runs: pnpm's
  recursive delete can follow a junction into the target and erase the source
  tree (this happened once; see the 2026-12-03 note);
- verifies the compatibility gate afterwards and restores the backup on failure.

.EXAMPLE
pwsh -File scripts/validation/install-desktop-tgz.ps1 -Dist dist/1.1.0-<commit>
#>
[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)][string]$Dist,
  [string]$Profile = (Join-Path $env:USERPROFILE '.dsh\profiles\desktop'),
  [string]$Dsh = (Join-Path $env:LOCALAPPDATA 'Programs\DeepSeek Harness\resources\runtime\cli\bin\dsh.cmd'),
  [switch]$Force
)

$ErrorActionPreference = 'Stop'
function Say($text) { Write-Host "[guide-install] $text" }

$dist = (Resolve-Path -LiteralPath $Dist).Path
$profileDir = (Resolve-Path -LiteralPath $Profile).Path
$tgz = @(Get-ChildItem -LiteralPath $dist -Filter '*.tgz' -File | Sort-Object Name)
if ($tgz.Count -ne 7) { throw "expected 7 tgz in $dist, found $($tgz.Count)" }
if (-not (Test-Path -LiteralPath $Dsh)) { throw "dsh CLI not found: $Dsh" }

$running = @(Get-Process -Name 'DeepSeek Harness' -ErrorAction SilentlyContinue)
if ($running.Count -gt 0 -and -not $Force) {
  throw "DeepSeek Harness is running ($($running.Count) process(es)); close it first, then rerun. Use -Force only if you know the profile is not in use."
}

$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$backup = Join-Path $env:USERPROFILE ".dsh\backups\desktop-tgz-$stamp"
New-Item -ItemType Directory -Force -Path $backup | Out-Null
$files = @('package.json', 'pnpm-lock.yaml', 'cordis.yml', 'cordis.patch.yml', 'pnpm-workspace.yaml')
$before = @{}
foreach ($name in $files) {
  $path = Join-Path $profileDir $name
  $before[$name] = Test-Path -LiteralPath $path
  if ($before[$name]) { Copy-Item -LiteralPath $path -Destination (Join-Path $backup $name) -Force }
}
Copy-Item -LiteralPath (Join-Path $profileDir 'package.json') -Destination (Join-Path $profileDir "package.json.bak-$stamp") -Force
Say "profile backed up to $backup"

function Restore-Backup {
  Say 'restoring the profile backup'
  foreach ($name in $files) {
    $path = Join-Path $profileDir $name
    if ($before[$name]) { Copy-Item -LiteralPath (Join-Path $backup $name) -Destination $path -Force }
    elseif (Test-Path -LiteralPath $path) { Remove-Item -LiteralPath $path -Force }
  }
}

try {
  # pnpm replaces `link:` dependencies, and on Windows its recursive delete can
  # follow a junction into the target directory (Node's fs.rm does this too).
  # That deleted the source tree once during the first cold install. Detach the
  # junctions ourselves (cmd rmdir removes the junction only) and drop the specs
  # before pnpm runs.
  $manifestPath = Join-Path $profileDir 'package.json'
  $manifest = Get-Content -LiteralPath $manifestPath -Raw -Encoding utf8 | ConvertFrom-Json
  $detached = @()
  $detachedTargets = @()
  foreach ($property in @($manifest.dependencies.PSObject.Properties)) {
    if ($property.Name -notlike '@local/dsh-guide-*' -or $property.Value -notlike 'link:*') { continue }
    $detachedTargets += [pscustomobject]@{ Name = $property.Name; Target = $property.Value.Substring(5) }
    $linkPath = Join-Path (Join-Path $profileDir 'node_modules') ($property.Name -replace '/', '\')
    if (Test-Path -LiteralPath $linkPath) {
      $item = Get-Item -LiteralPath $linkPath -Force
      if (-not ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        throw "refusing to replace $($property.Name): $linkPath is a real directory, not a junction"
      }
      & cmd /c rmdir "$linkPath"
      if (Test-Path -LiteralPath $linkPath) { throw "could not detach junction $linkPath" }
    }
    $manifest.dependencies.PSObject.Properties.Remove($property.Name)
    $detached += $property.Name
  }
  if ($detached.Count -gt 0) {
    $manifest | ConvertTo-Json -Depth 12 | Set-Content -LiteralPath $manifestPath -Encoding utf8
    Say "detached link: deps safely -> $($detached -join ', ')"
  }

  $cache = Join-Path $profileDir '.guide-manager\package-cache'
  New-Item -ItemType Directory -Force -Path $cache | Out-Null
  $cached = @()
  foreach ($file in $tgz) {
    $sha = (Get-FileHash -LiteralPath $file.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
    $target = Join-Path $cache "$sha.tgz"
    if (-not (Test-Path -LiteralPath $target)) { Copy-Item -LiteralPath $file.FullName -Destination $target -Force }
    $cached += $target
  }
  Say "cached $($cached.Count) artifacts under $cache"

  # dsh.cmd forwards arguments through cmd.exe, which mangles non-ASCII paths;
  # the cache path above is ASCII, so pass those absolute paths.
  $output = & $Dsh plugin --profile desktop add @cached --save-exact --config.auto-install-peers=false --ignore-scripts 2>&1
  $output | Write-Host
  if ($LASTEXITCODE -ne 0) { throw "pnpm add failed with exit code $LASTEXITCODE" }

  $manifest = Get-Content -LiteralPath (Join-Path $profileDir 'package.json') -Raw -Encoding utf8 | ConvertFrom-Json
  $links = @($manifest.dependencies.PSObject.Properties | Where-Object { $_.Name -like '@local/dsh-guide-*' -and $_.Value -notlike 'file:*' })
  if ($links.Count -gt 0) { throw "still not file: specs -> $($links.Name -join ', ')" }

  # A junction-following delete would leave the source tree empty while the
  # profile looks fine. Fail loudly so the operator can `git restore` at once.
  foreach ($entry in $detachedTargets) {
    $targetPath = $entry.Target -replace '/', '\'
    if (-not (Test-Path -LiteralPath $targetPath)) { throw "source tree missing after install: $targetPath (run git restore in the repo)" }
    if (@(Get-ChildItem -LiteralPath $targetPath -Force -ErrorAction SilentlyContinue).Count -eq 0) { throw "source tree is empty after install: $targetPath (run git restore in the repo)" }
  }

  $gate = & $Dsh plugin --profile desktop ls 2>&1
  $bad = @($gate | Select-String -Pattern 'incompatible')
  if ($bad.Count -gt 0) { throw "compatibility gate still reports $($bad.Count) incompatible line(s)" }

  $receipt = [ordered]@{
    status = 'installed-awaiting-restart'
    at = (Get-Date).ToString('o')
    dist = $dist
    profile = $profileDir
    backup = $backup
    artifacts = @($tgz | ForEach-Object { [ordered]@{ file = $_.Name; sha256 = (Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash.ToLowerInvariant() } })
    detachedLinks = $detached
    packages = @($manifest.dependencies.PSObject.Properties | Where-Object { $_.Name -like '@local/dsh-guide-*' } | ForEach-Object { "$($_.Name)=$($_.Value)" })
    incompatible = 0
  }
  $receiptPath = Join-Path $backup 'receipt.json'
  $receipt | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath $receiptPath -Encoding utf8
  Say "installed; receipt: $receiptPath"
  Say 'start DSH, then confirm the panel opens and dsh plugin ls stays clean.'
} catch {
  Write-Host "[guide-install] FAILED: $($_.Exception.Message)" -ForegroundColor Red
  Restore-Backup
  throw
}
