<#
.SYNOPSIS
  Deploys the Supabase Edge Functions the live project is missing.

.DESCRIPTION
  As of 2026-10-21 the live project returns 404 for three functions the app
  calls:

    voice-search    voice search ("find me a plumber"). Gemini listens to the
                    recording, works out what the person wants and picks
                    matching open errands. Without it the app falls back to
                    on-device understanding, which handles common phrases only.
    send-push       turns notifications into phone pushes. Called by the
                    trigger in supabase/patches/018_push_delivery.sql, which
                    sends no JWT — hence --no-verify-jwt. The function only
                    trusts the notification id and reads everything else from
                    the database, so this is safe.
    delete-account  Settings → Delete account. Without it, deleting fails.

  bila-collect is already deployed and is left alone.

  Run `npx supabase login` first (it opens your browser). voice-search also
  needs your Gemini API key (Google AI Studio) as a secret. Set it yourself,
  once — it lives only on Supabase's servers, never in the app:

    npx.cmd supabase secrets set GEMINI_API_KEY=<your key> --project-ref frovgnckqgifbnhfgnqq

  Optional: GEMINI_MODEL to pin a model (default gemini-flash-latest), and
  ANTHROPIC_API_KEY to keep Claude as a backup if a Gemini call fails.

.EXAMPLE
  ./scripts/deploy-functions.ps1
#>
$ErrorActionPreference = 'Stop'
$projectRef = 'frovgnckqgifbnhfgnqq'
Set-Location (Join-Path $PSScriptRoot '..')

# npx.cmd, not npx: the npx.ps1 shim is blocked by the default execution policy.
# --use-api bundles on Supabase's side, so Docker is not needed on this PC.
$deploys = @(
  @{ Name = 'send-push'; Args = @('--no-verify-jwt') },
  @{ Name = 'delete-account'; Args = @() },
  @{ Name = 'voice-search'; Args = @() }
)

foreach ($fn in $deploys) {
  Write-Host "Deploying $($fn.Name)..." -ForegroundColor Cyan
  & npx.cmd --yes supabase functions deploy $fn.Name --project-ref $projectRef --use-api @($fn.Args)
  if ($LASTEXITCODE -ne 0) {
    Write-Error "Deploying $($fn.Name) failed. Are you logged in (npx supabase login)?"
    exit 1
  }
}

Write-Host ""
Write-Host "Deployed. If voice search says it is not configured, set GEMINI_API_KEY (see the top of this file)." -ForegroundColor Green
