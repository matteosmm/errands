<#
.SYNOPSIS
  Copies the variables in .env up to EAS so cloud builds have them.

.DESCRIPTION
  EAS does not upload .env — it is gitignored, and EAS respects that when
  packaging the project. Without these set on the EAS side:

    * RNMAPBOX_MAPS_DOWNLOAD_TOKEN missing  -> the Gradle build FAILS, because
      it cannot download the Mapbox native SDK.
    * EXPO_PUBLIC_SUPABASE_* missing        -> the build succeeds and the app
      installs, but nothing loads.

  Values are piped straight from .env to the EAS CLI, so no secret is printed
  to the terminal or pasted by hand.

  Run `npx eas login` first.

.EXAMPLE
  ./scripts/push-env-to-eas.ps1
  ./scripts/push-env-to-eas.ps1 -Environment production
  ./scripts/push-env-to-eas.ps1 -DryRun
#>
param(
  [ValidateSet('development', 'preview', 'production')]
  [string]$Environment = 'preview',

  [switch]$DryRun
)

$ErrorActionPreference = 'Stop'
$envFile = Join-Path $PSScriptRoot '..\.env'

if (-not (Test-Path $envFile)) {
  Write-Error "No .env found at $envFile"
  exit 1
}

# Anything without the EXPO_PUBLIC_ prefix is a real secret. EXPO_PUBLIC_ values
# are compiled into the app bundle anyway, so marking them secret would be
# theatre — and 'secret' variables cannot be read back, which makes them
# needlessly awkward to audit later.
function Get-Visibility([string]$name) {
  if ($name.StartsWith('EXPO_PUBLIC_')) { return 'plaintext' }
  return 'secret'
}

$pushed = 0
$skipped = 0

Get-Content $envFile | ForEach-Object {
  $line = $_.Trim()
  if (-not $line -or $line.StartsWith('#')) { return }

  $parts = $line -split '=', 2
  if ($parts.Count -ne 2) { return }

  $name = $parts[0].Trim()
  $value = $parts[1].Trim()

  if (-not $value) {
    Write-Host ("  skip  {0,-36} (empty)" -f $name) -ForegroundColor DarkGray
    $script:skipped++
    return
  }

  $visibility = Get-Visibility $name
  Write-Host ("  push  {0,-36} {1}" -f $name, $visibility) -ForegroundColor Cyan

  if ($DryRun) { $script:pushed++; return }

  # --force overwrites an existing variable of the same name in this environment.
  & npx eas env:create `
    --environment $Environment `
    --name $name `
    --value $value `
    --visibility $visibility `
    --scope project `
    --non-interactive `
    --force

  if ($LASTEXITCODE -ne 0) {
    Write-Error "Failed on $name. Are you logged in (npx eas login) and linked (npx eas init)?"
    exit 1
  }
  $script:pushed++
}

Write-Host ""
if ($DryRun) {
  Write-Host "Dry run: $pushed would be pushed to '$Environment', $skipped skipped." -ForegroundColor Yellow
} else {
  Write-Host "Pushed $pushed variables to the '$Environment' environment." -ForegroundColor Green
  Write-Host "Verify with: npx eas env:list --environment $Environment"
}
