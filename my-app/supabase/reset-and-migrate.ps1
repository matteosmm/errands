#!/usr/bin/env pwsh
<#
.SYNOPSIS
    Resets local Supabase database and reruns all migrations

.DESCRIPTION
    This script will:
    1. Reset the local Supabase database (drops all data)
    2. Rerun all migrations including the fixed laundry tables
#>

$ErrorActionPreference = "Stop"

# Colors for output
function Write-Success { Write-Host "✓ $args" -ForegroundColor Green }
function Write-Info { Write-Host "ℹ $args" -ForegroundColor Cyan }
function Write-Warn { Write-Host "⚠ $args" -ForegroundColor Yellow }
function Write-Fail { Write-Host "✗ $args" -ForegroundColor Red }

Write-Host ""
Write-Host "================================" -ForegroundColor Yellow
Write-Warn "DATABASE RESET WARNING"
Write-Host "================================" -ForegroundColor Yellow
Write-Host ""
Write-Warn "This will DELETE ALL DATA in your local database!"
Write-Host ""
Write-Host "This will:" -ForegroundColor Cyan
Write-Host "  • Drop all tables and data"
Write-Host "  • Rerun all migrations from scratch"
Write-Host "  • Fix the laundry tables migration"
Write-Host ""

$confirm = Read-Host "Type 'RESET' to continue"
if ($confirm -ne "RESET") {
    Write-Info "Cancelled by user"
    exit 0
}

Write-Host ""
Write-Info "Resetting local Supabase database..."
Write-Host ""

try {
    # Reset the database
    supabase db reset
    
    if ($LASTEXITCODE -eq 0) {
        Write-Host ""
        Write-Success "Database reset successful!"
        Write-Host ""
        Write-Info "All migrations have been rerun"
        Write-Info "The laundry tables should now be created correctly"
        Write-Host ""
        Write-Success "Next steps:"
        Write-Host "  1. Restart your app: npm start"
        Write-Host "  2. Test the laundry feature"
    } else {
        Write-Fail "Database reset failed with exit code: $LASTEXITCODE"
        exit 1
    }
} catch {
    Write-Fail "Error during database reset: $_"
    exit 1
}
