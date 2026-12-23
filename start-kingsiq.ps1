# ==============================================================================
# KINGSIQ - Punjab Kings Cricket Intelligence & Analytics Launcher (PowerShell)
# Starts:
#   1. Python Cricket & Excel Analysis Engine (FastAPI / Uvicorn) on PYTHON_PORT
#   2. Node.js Express Backend on PORT (runs additive DB migrations & PBKS sync)
#   3. React + Vite Dual-Theme Frontend on 5173
# ==============================================================================

$ErrorActionPreference = "Stop"
$RootDir = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $RootDir

Write-Host ""
Write-Host "=====================================================" -ForegroundColor Red
Write-Host "  KINGSIQ - PBKS Cricket Intelligence Launcher" -ForegroundColor White
Write-Host "=====================================================" -ForegroundColor Red
Write-Host ""

# 1. Ensure root .env exists (bootstrap from .env.example on fresh clone)
$EnvPath = Join-Path $RootDir ".env"
$EnvExamplePath = Join-Path $RootDir ".env.example"
if (-not (Test-Path $EnvPath)) {
    if (-not (Test-Path $EnvExamplePath)) {
        Write-Error "Neither .env nor .env.example was found at $RootDir."
        exit 1
    }
    Copy-Item -Path $EnvExamplePath -Destination $EnvPath
    Write-Host "[INFO] Created .env from .env.example for first-time setup." -ForegroundColor Yellow
    Write-Host "[INFO] You can configure PostgreSQL and Gemini credentials inside the app under" -ForegroundColor Yellow
    Write-Host "       Settings -> Credentials & Environment, or by editing $EnvPath directly." -ForegroundColor Yellow
    Write-Host ""
}

function Get-EnvValue {
    param([string]$Key, [string]$Default)
    $line = Get-Content $EnvPath | Where-Object { $_ -match "^\s*$Key=" } | Select-Object -First 1
    if ($null -ne $line) {
        $val = ($line -replace "^\s*$Key=", "").Trim()
        if (($val.StartsWith('"') -and $val.EndsWith('"')) -or ($val.StartsWith("'") -and $val.EndsWith("'"))) {
            if ($val.Length -ge 2) {
                $val = $val.Substring(1, $val.Length - 2)
            }
        }
        if ($val.Length -gt 0) {
            return $val
        }
    }
    return $Default
}

$PythonHost = Get-EnvValue "PYTHON_HOST" "127.0.0.1"
$PythonPort = Get-EnvValue "PYTHON_PORT" "8000"
$BackendPort = Get-EnvValue "PORT" "5000"
$FrontendPort = "5173"

# 2. Verify required folders & runtime binaries
$PythonExe = Join-Path $RootDir "analysis-engine\.venv\Scripts\python.exe"
if (-not (Test-Path $PythonExe)) {
    Write-Error "Python virtual environment not found at $PythonExe. Run setup instructions in README.md first."
    exit 1
}

if (-not (Test-Path (Join-Path $RootDir "backend\node_modules"))) {
    Write-Error "Backend dependencies missing. Run 'npm install' inside backend/ first."
    exit 1
}

if (-not (Test-Path (Join-Path $RootDir "frontend\node_modules"))) {
    Write-Error "Frontend dependencies missing. Run 'npm install' inside frontend/ first."
    exit 1
}

# Ensure upload, branding & temp directories exist
New-Item -ItemType Directory -Force -Path (Join-Path $RootDir "uploads\branding") | Out-Null
New-Item -ItemType Directory -Force -Path (Join-Path $RootDir "temp\cache") | Out-Null

# 3. Start services in dedicated terminal windows
Write-Host "[1/3] Starting Python Cricket & Analysis Engine on http://${PythonHost}:${PythonPort} ..." -ForegroundColor Yellow
$EngineCmd = "Set-Location '$RootDir\analysis-engine'; & '$PythonExe' -m uvicorn app.main:app --host $PythonHost --port $PythonPort"
$EngineProc = Start-Process powershell -ArgumentList "-NoExit", "-Command", $EngineCmd -PassThru

Write-Host "[2/3] Starting Node.js Express Backend on http://localhost:${BackendPort} ..." -ForegroundColor Yellow
$BackendCmd = "Set-Location '$RootDir\backend'; npm start"
$BackendProc = Start-Process powershell -ArgumentList "-NoExit", "-Command", $BackendCmd -PassThru

Write-Host "[3/3] Starting Vite React Frontend on http://localhost:${FrontendPort} ..." -ForegroundColor Yellow
$FrontendCmd = "Set-Location '$RootDir\frontend'; npm run dev"
$FrontendProc = Start-Process powershell -ArgumentList "-NoExit", "-Command", $FrontendCmd -PassThru

# 4. Health check polling
function Wait-ForHealth {
    param([string]$Name, [string]$Url, [int]$MaxAttempts = 25)
    for ($i = 1; $i -le $MaxAttempts; $i++) {
        try {
            $resp = Invoke-RestMethod -Uri $Url -TimeoutSec 2 -Method Get
            Write-Host "  [OK] $Name is ready ($Url)" -ForegroundColor Green
            return $true
        } catch {
            Start-Sleep -Milliseconds 800
        }
    }
    Write-Host "  [WARN] $Name did not respond in time ($Url)" -ForegroundColor DarkYellow
    return $false
}

Write-Host ""
Write-Host "Checking service health..." -ForegroundColor Cyan
Wait-ForHealth "Python Engine" "http://${PythonHost}:${PythonPort}/health" | Out-Null
Wait-ForHealth "Backend API" "http://localhost:${BackendPort}/api/health" | Out-Null
Wait-ForHealth "Cricket Dashboard" "http://localhost:${BackendPort}/api/cricket/dashboard" | Out-Null
Wait-ForHealth "Frontend UI" "http://localhost:${FrontendPort}" | Out-Null

Write-Host ""
Write-Host "KINGSIQ PBKS Cricket Intelligence is running:" -ForegroundColor Green
Write-Host "  Frontend : http://localhost:${FrontendPort}" -ForegroundColor White
Write-Host "  Backend  : http://localhost:${BackendPort}/api/health" -ForegroundColor White
Write-Host "  Cricket  : http://localhost:${BackendPort}/api/cricket/dashboard" -ForegroundColor White
Write-Host "  Python   : http://${PythonHost}:${PythonPort}/health" -ForegroundColor White
Write-Host ""
Write-Host "Tip: Open Settings -> Credentials & Environment to configure PostgreSQL, Gemini AI," -ForegroundColor Gray
Write-Host "     or toggle between With AI and Without AI modes at any time." -ForegroundColor Gray
Write-Host "Close the spawned service windows to stop KINGSIQ." -ForegroundColor Gray
Write-Host ""
