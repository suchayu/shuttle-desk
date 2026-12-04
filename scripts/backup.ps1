# Backs up the tournament database. The backup contains personal data: keep it private.
# Usage:
#   scripts\backup.ps1                         one backup into .\backups
#   scripts\backup.ps1 -Folder "D:\Backups"    a different folder (e.g. a USB stick or OneDrive)
#   scripts\backup.ps1 -EveryMinutes 5         keep backing up every 5 minutes during play (Ctrl+C to stop)
param(
    [string]$Folder = (Join-Path (Split-Path -Parent $PSScriptRoot) 'backups'),
    [int]$EveryMinutes = 0,
    [int]$Keep = 50
)
$ErrorActionPreference = 'Stop'
$compose = Join-Path (Split-Path -Parent $PSScriptRoot) 'docker-compose.yml'
New-Item -ItemType Directory -Force $Folder | Out-Null

function Invoke-Backup {
    $stamp = Get-Date -Format 'yyyy-MM-dd_HHmmss'
    $file = Join-Path $Folder "badminton_$stamp.dump"
    # pg_dump runs inside the database container, then the file is copied out (binary-safe).
    docker compose -f $compose exec -T db pg_dump -U badminton -d badminton -Fc -f /tmp/backup.dump
    if ($LASTEXITCODE -ne 0) { throw 'pg_dump failed. Is the database running (docker compose up -d)?' }
    docker compose -f $compose cp db:/tmp/backup.dump $file
    if ($LASTEXITCODE -ne 0 -or -not (Test-Path $file)) { throw "Could not copy the backup to $file" }
    Write-Host "Saved $file"
    Get-ChildItem $Folder -Filter 'badminton_*.dump' | Sort-Object Name -Descending | Select-Object -Skip $Keep | Remove-Item
}

if ($EveryMinutes -le 0) { Invoke-Backup; exit 0 }
while ($true) {
    try { Invoke-Backup } catch { Write-Warning $_ }
    Start-Sleep -Seconds ($EveryMinutes * 60)
}
