# Starts everything the scorer's laptop needs for tournament day, in one go:
#   1. Docker Desktop and PostgreSQL     2. frees the app's ports (stops a copy left running)
#   3. the admin app and public site builds     4. the backend at http://localhost:8080 (opened in the browser)
#
# Usage: double-click "Start Shuttle Desk.cmd" in the project folder, or from PowerShell in the project folder:
#   powershell -ExecutionPolicy Bypass -File scripts\start.ps1 [-rebuild] [-screen-lan] [-no-publish]
#
#   -rebuild      rebuild the admin app and public site first (after updating the code)
#   -screen-lan   also show the court screen to TVs on the venue Wi-Fi at http://<laptop IP>:8081
#   -no-publish   don't push results to the website from this run
#
# Publishing: if PUBLISH_DIR is not set and the results folder "shuttle-desk-data" sits next to this project
# folder, results are published from it (PUBLISH_GIT=true, every PUBLISH_DELAY_SECONDS, default 300).
# Set PUBLISH_DIR / PUBLISH_GIT / PUBLISH_DELAY_SECONDS yourself to override. See docs/DEPLOY.md.

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$env:Path = [System.Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [System.Environment]::GetEnvironmentVariable('Path', 'User')

function Write-Step([string]$text) { Write-Host ''; Write-Host "== $text" -ForegroundColor Cyan }

function Stop-PortOwner([int]$port) {
    # Whatever is listening on the port: usually a copy of the app left running (an orphaned java).
    $owners = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue |
        Select-Object -ExpandProperty OwningProcess -Unique
    foreach ($procId in $owners) {
        if ($procId -le 4) { throw "Port $port is held by Windows itself (PID $procId). Set HTTP_PORT to another port." }
        $proc = Get-CimInstance Win32_Process -Filter "ProcessId=$procId"
        if (-not $proc) { continue }
        Write-Host "Port $port is in use by $($proc.Name) (PID $procId). Stopping it..." -ForegroundColor Yellow
        # The app runs in a java started by sbt (also java): stop that sbt too, so it can't hold the build lock.
        $parent = Get-CimInstance Win32_Process -Filter "ProcessId=$($proc.ParentProcessId)"
        Stop-Process -Id $procId -Force -ErrorAction SilentlyContinue
        if ($parent -and $parent.Name -eq 'java.exe' -and $parent.CommandLine -like '*sbt*') {
            Write-Host "  also stopping its sbt (PID $($parent.ProcessId))"
            Stop-Process -Id $parent.ProcessId -Force -ErrorAction SilentlyContinue
        }
    }
    for ($i = 0; $i -lt 20; $i++) {
        if (-not (Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue)) { return }
        Start-Sleep -Milliseconds 500
    }
    throw "Port $port is still in use. Close the program using it and try again."
}

function Test-Port([int]$port) {
    $client = New-Object System.Net.Sockets.TcpClient
    try { $client.Connect('127.0.0.1', $port); return $true } catch { return $false } finally { $client.Dispose() }
}

# ---- 1. Docker and the database ------------------------------------------------------------------------------
Write-Step 'Database'
cmd /c "docker info >nul 2>&1"
if ($LASTEXITCODE -ne 0) {
    $dockerApp = "$env:ProgramFiles\Docker\Docker\Docker Desktop.exe"
    if (-not (Test-Path $dockerApp)) { throw 'Docker is not running and Docker Desktop was not found. Start Docker Desktop, then run this again.' }
    Write-Host 'Starting Docker Desktop (this can take a minute)...'
    Start-Process $dockerApp
    $ready = $false
    for ($i = 0; $i -lt 60 -and -not $ready; $i++) {
        Start-Sleep -Seconds 3
        cmd /c "docker info >nul 2>&1"
        $ready = ($LASTEXITCODE -eq 0)
    }
    if (-not $ready) { throw 'Docker Desktop did not start within 3 minutes. Start it by hand, then run this again.' }
}
docker compose -f "$root\docker-compose.yml" up -d
if ($LASTEXITCODE -ne 0) { throw 'Could not start the database. If another PostgreSQL uses port 5432, stop it first.' }
$dbReady = $false
for ($i = 0; $i -lt 30 -and -not $dbReady; $i++) {
    $dbReady = Test-Port 5432
    if (-not $dbReady) { Start-Sleep -Seconds 1 }
}
if (-not $dbReady) { throw 'The database did not open port 5432 within 30 seconds.' }
Write-Host 'Database is running.'

# ---- 2. Free the app's ports ---------------------------------------------------------------------------------
Write-Step 'Ports'
$httpPort = if ($env:HTTP_PORT) { [int]$env:HTTP_PORT } else { 8080 }
Stop-PortOwner $httpPort
if ($args -contains '-screen-lan') {
    $env:SCREEN_LAN_PORT = '8081'
    Stop-PortOwner 8081
}
Write-Host "Port $httpPort is free."

# ---- 3. Builds -----------------------------------------------------------------------------------------------
$rebuild = $args -contains '-rebuild'
if ($rebuild -or -not (Test-Path "$root\frontend\dist\admin\browser\index.html")) {
    Write-Step 'Building the admin app'
    Push-Location "$root\frontend"
    npx ng build admin
    $ok = $LASTEXITCODE -eq 0
    Pop-Location
    if (-not $ok) { throw 'The admin app build failed (see above).' }
}
# The public site, which the laptop also serves at /site/ for the venue court screen.
if ($rebuild -or -not (Test-Path "$root\frontend\dist\public\browser\index.html")) {
    Write-Step 'Building the public site (for the court screen)'
    Push-Location "$root\frontend"
    npx ng build public
    $ok = $LASTEXITCODE -eq 0
    Pop-Location
    if (-not $ok) { throw 'The public site build failed (see above).' }
}

# ---- 4. Publishing settings ----------------------------------------------------------------------------------
Write-Step 'Website publishing'
$dataDir = Join-Path (Split-Path -Parent $root) 'shuttle-desk-data'
if ($args -contains '-no-publish') {
    Remove-Item Env:PUBLISH_GIT -ErrorAction SilentlyContinue
    Write-Host 'Off for this run (-no-publish): results stay on this laptop.'
} elseif ($env:PUBLISH_DIR) {
    Write-Host "Using PUBLISH_DIR = $env:PUBLISH_DIR (PUBLISH_GIT = $env:PUBLISH_GIT)"
} elseif (Test-Path (Join-Path $dataDir '.git')) {
    $env:PUBLISH_DIR = $dataDir
    $env:PUBLISH_GIT = 'true'
    Write-Host "Publishing results from $dataDir"
} else {
    Write-Host 'No results folder (shuttle-desk-data) next to this project: results stay on this laptop.'
}
if ($env:PUBLISH_GIT -eq 'true') {
    if (-not $env:PUBLISH_DELAY_SECONDS) { $env:PUBLISH_DELAY_SECONDS = '300' }
    Write-Host "Changes reach the website within $([int]$env:PUBLISH_DELAY_SECONDS / 60) min, plus about 2 min for GitHub to build it."
}

# ---- 5. The app ----------------------------------------------------------------------------------------------
Write-Step 'Starting Shuttle Desk'
Write-Host "The browser opens http://localhost:$httpPort when the app is ready. Keep this window open; Ctrl+C stops the app."
Write-Host "Court screen (TV): http://localhost:$httpPort/site/#/screen  (or 'Court screen' in the admin header)"
# Opens the admin app in the browser once the server answers (gives up after 5 minutes).
$null = Start-Job -ArgumentList $httpPort -ScriptBlock {
    param($port)
    for ($i = 0; $i -lt 150; $i++) {
        Start-Sleep -Seconds 2
        $client = New-Object System.Net.Sockets.TcpClient
        try { $client.Connect('127.0.0.1', $port); Start-Process "http://localhost:$port"; return } catch { } finally { $client.Dispose() }
    }
}
Push-Location "$root\backend"
try { sbt -batch run } finally { Pop-Location }
