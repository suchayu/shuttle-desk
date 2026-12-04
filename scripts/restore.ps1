# Restores a backup made by backup.ps1, e.g. onto a second laptop that takes over mid-tournament.
# WARNING: replaces everything in the local tournament database. Stop the backend first.
# Usage:   scripts\restore.ps1 -File "D:\Backups\badminton_2026-05-16_143000.dump"
param([Parameter(Mandatory = $true)][string]$File)
$ErrorActionPreference = 'Stop'
$compose = Join-Path (Split-Path -Parent $PSScriptRoot) 'docker-compose.yml'
if (-not (Test-Path $File)) { throw "Backup not found: $File" }

$answer = Read-Host "This replaces ALL data in the local database with $File. Type YES to continue"
if ($answer -ne 'YES') { Write-Host 'Cancelled.'; exit 1 }

docker compose -f $compose up -d
docker compose -f $compose cp $File db:/tmp/restore.dump
docker compose -f $compose exec -T db pg_restore -U badminton -d badminton --clean --if-exists --no-owner /tmp/restore.dump
if ($LASTEXITCODE -ne 0) { throw 'pg_restore reported a problem; check the messages above.' }
Write-Host 'Restored. Start the backend again (scripts\start.ps1).'
