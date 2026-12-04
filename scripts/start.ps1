# Starts everything the scorer's laptop needs for tournament day:
#   1. PostgreSQL (Docker)   2. the admin app build   3. the backend at http://localhost:8080
# Usage (from the repo root):   powershell -ExecutionPolicy Bypass -File scripts\start.ps1
# Publishing to GitHub: set PUBLISH_DIR to your site checkout and PUBLISH_GIT=true first (see docs/DEPLOY.md).

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$env:Path = [System.Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [System.Environment]::GetEnvironmentVariable('Path', 'User')

Write-Host 'Starting the database...'
docker compose -f "$root\docker-compose.yml" up -d

if (-not (Test-Path "$root\frontend\dist\admin\browser\index.html") -or $args -contains '-rebuild') {
    Write-Host 'Building the admin app...'
    Push-Location "$root\frontend"
    npx ng build admin
    Pop-Location
}

# The public site, which the laptop also serves at /site/ for the venue court screen.
if (-not (Test-Path "$root\frontend\dist\public\browser\index.html") -or $args -contains '-rebuild') {
    Write-Host 'Building the public site (for the court screen)...'
    Push-Location "$root\frontend"
    npx ng build public
    Pop-Location
}

# Court screen on a TV over Wi-Fi: run with -screen-lan to also serve the screen (read-only, no admin)
# to the local network on port 8081. Open http://<this laptop's IP>:8081 on the TV.
if ($args -contains '-screen-lan') { $env:SCREEN_LAN_PORT = '8081' }

Write-Host 'Starting the backend. Open http://localhost:8080 when it says the server started. Ctrl+C to stop.'
Write-Host 'Court screen (TV): http://localhost:8080/site/#/screen  (or "Court screen" in the admin header)'
Push-Location "$root\backend"
sbt -batch run
Pop-Location
