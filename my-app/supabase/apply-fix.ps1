#!/usr/bin/env pwsh
<#
.SYNOPSIS
    Applies the earthdistance extension fix to the Supabase database

.DESCRIPTION
    This script runs the fix-earthdistance.sql script against your Supabase database
    to enable required extensions and fix the geospatial index.

.PARAMETER Remote
    Apply fix to remote Supabase database instead of local

.EXAMPLE
    .\apply-fix.ps1
    Applies fix to local Supabase instance

.EXAMPLE
    .\apply-fix.ps1 -Remote
    Applies fix to remote Supabase database
#>

param(
    [switch]$Remote
)

$ErrorActionPreference = "Stop"

# Colors for output
function Write-Success { Write-Host "✓ $args" -ForegroundColor Green }
function Write-Info { Write-Host "ℹ $args" -ForegroundColor Cyan }
function Write-Warn { Write-Host "⚠ $args" -ForegroundColor Yellow }
function Write-Fail { Write-Host "✗ $args" -ForegroundColor Red }

Write-Info "Laundry Migration Fix Script"
Write-Host "================================" -ForegroundColor Cyan
Write-Host ""

# Check if supabase CLI is installed
try {
    $null = Get-Command supabase -ErrorAction Stop
    Write-Success "Supabase CLI found"
} catch {
    Write-Fail "Supabase CLI not found"
    Write-Host "Please install it from: https://supabase.com/docs/guides/cli" -ForegroundColor Yellow
    exit 1
}

# Get script directory
$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$fixScript = Join-Path $scriptDir "fix-earthdistance.sql"

# Verify fix script exists
if (-not (Test-Path $fixScript)) {
    Write-Fail "Fix script not found: $fixScript"
    exit 1
}

Write-Success "Fix script found: fix-earthdistance.sql"
Write-Host ""

# Determine target
if ($Remote) {
    Write-Info "Target: Remote Supabase database"
    Write-Warn "Make sure you have linked to a remote project"
    Write-Host ""
    
    # Confirm before proceeding
    $confirm = Read-Host "Apply fix to REMOTE database? (yes/no)"
    if ($confirm -ne "yes") {
        Write-Info "Cancelled by user"
        exit 0
    }
    
    Write-Info "Applying fix to remote database..."
    supabase db execute --file $fixScript --linked
    
} else {
    Write-Info "Target: Local Supabase database"
    Write-Host ""
    
    # Check if local Supabase is running
    Write-Info "Checking if local Supabase is running..."
    try {
        supabase status 2>$null | Out-Null
        Write-Success "Local Supabase is running"
    } catch {
        Write-Warn "Local Supabase may not be running"
        Write-Info "Starting local Supabase..."
        supabase start
    }
    
    Write-Info "Applying fix to local database..."
    supabase db execute --file $fixScript --local
}

# Check exit code
if ($LASTEXITCODE -eq 0) {
    Write-Host ""
    Write-Success "Fix applied successfully!"
    Write-Host ""
    Write-Info "Next steps:"
    Write-Host "  1. Verify the fix by checking your laundry orders table"
    Write-Host "  2. Test creating a laundry order"
    Write-Host "  3. Check that geospatial queries work"
} else {
    Write-Host ""
    Write-Fail "Fix failed with exit code: $LASTEXITCODE"
    Write-Info "Check the output above for error details"
    Write-Info "See FIX-LAUNDRY-MIGRATION.md for troubleshooting"
    exit 1
}
