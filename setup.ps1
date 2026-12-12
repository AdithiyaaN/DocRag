# docRag — Windows Setup Script
# Run with: powershell -ExecutionPolicy Bypass -File setup.ps1
# Requires: Windows 10 1809+ or Windows 11 (for winget)

$ErrorActionPreference = "Stop"

# ── Colours ────────────────────────────────────────────────────────────────────
function Info    { Write-Host "-> $args" -ForegroundColor Cyan }
function Success { Write-Host "v  $args" -ForegroundColor Green }
function Warn    { Write-Host "!  $args" -ForegroundColor Yellow }
function Err     { Write-Host "x  $args" -ForegroundColor Red; exit 1 }

Write-Host ""
Write-Host "==============================" -ForegroundColor Cyan
Write-Host "      docRag -- setup         " -ForegroundColor Cyan
Write-Host "==============================" -ForegroundColor Cyan
Write-Host ""

# ── Helper: refresh PATH in current session ────────────────────────────────────
function Refresh-Path {
  $env:Path = [System.Environment]::GetEnvironmentVariable("Path","Machine") + ";" +
              [System.Environment]::GetEnvironmentVariable("Path","User")
}

# ── Helper: check winget ───────────────────────────────────────────────────────
if (-not (Get-Command winget -ErrorAction SilentlyContinue)) {
  Err "winget not found. Install 'App Installer' from the Microsoft Store, then re-run this script."
}

# ── 1. Node.js ─────────────────────────────────────────────────────────────────
if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  Info "Installing Node.js LTS..."
  winget install -e --id OpenJS.NodeJS.LTS --accept-source-agreements --accept-package-agreements
  Refresh-Path
} else {
  $nodeVer = (node -e "process.stdout.write(process.versions.node.split('.')[0])")
  if ([int]$nodeVer -lt 20) { Err "Node.js 20+ required (found v$nodeVer). Run: winget upgrade OpenJS.NodeJS.LTS" }
  Success "Node.js $(node --version) already installed"
}

# ── 2. pnpm ────────────────────────────────────────────────────────────────────
if (-not (Get-Command pnpm -ErrorAction SilentlyContinue)) {
  Info "Installing pnpm..."
  npm install -g pnpm
  Refresh-Path
} else {
  Success "pnpm $(pnpm --version) already installed"
}

# ── 3. Python 3.11 ─────────────────────────────────────────────────────────────
$python = $null
foreach ($candidate in @("python3.11", "python3", "python")) {
  if (Get-Command $candidate -ErrorAction SilentlyContinue) {
    $ver = & $candidate --version 2>&1
    if ($ver -match "3\.11") { $python = $candidate; break }
  }
}

if (-not $python) {
  Info "Installing Python 3.11..."
  winget install -e --id Python.Python.3.11 --accept-source-agreements --accept-package-agreements
  Refresh-Path
  $python = "python"
}
Success "Python found: $python"

# ── 4. ChromaDB ────────────────────────────────────────────────────────────────
$chromaOk = & $python -c "import chromadb" 2>&1
if ($LASTEXITCODE -ne 0) {
  Info "Installing ChromaDB and dependencies..."
  & $python -m pip install chromadb fastapi uvicorn opentelemetry-instrumentation-fastapi --quiet
} else {
  Success "ChromaDB already installed"
}

# Ensure fastapi is present
& $python -c "import fastapi" 2>&1 | Out-Null
if ($LASTEXITCODE -ne 0) {
  & $python -m pip install fastapi uvicorn opentelemetry-instrumentation-fastapi --quiet
}

# ── 5. PostgreSQL ──────────────────────────────────────────────────────────────
$pgCtl = $null
$createdb = $null
$psql = $null

# Check common install locations
$pgPaths = @(
  "C:\Program Files\PostgreSQL\16\bin",
  "C:\Program Files\PostgreSQL\15\bin",
  "$env:LOCALAPPDATA\Programs\PostgreSQL\16\bin"
)

foreach ($p in $pgPaths) {
  if (Test-Path "$p\pg_ctl.exe") {
    $pgCtl   = "$p\pg_ctl.exe"
    $createdb = "$p\createdb.exe"
    $psql    = "$p\psql.exe"
    $env:Path += ";$p"
    break
  }
}

if (-not $pgCtl) {
  if (Get-Command pg_ctl -ErrorAction SilentlyContinue) {
    $pgCtl    = "pg_ctl"
    $createdb = "createdb"
    $psql     = "psql"
  } else {
    Info "Installing PostgreSQL 16..."
    winget install -e --id PostgreSQL.PostgreSQL.16 --accept-source-agreements --accept-package-agreements
    Refresh-Path
    # Find newly installed pg
    foreach ($p in $pgPaths) {
      if (Test-Path "$p\pg_ctl.exe") {
        $pgCtl    = "$p\pg_ctl.exe"
        $createdb = "$p\createdb.exe"
        $psql     = "$p\psql.exe"
        $env:Path += ";$p"
        break
      }
    }
    if (-not $pgCtl) { Err "PostgreSQL installed but pg_ctl not found. Add PostgreSQL bin to PATH and re-run." }
  }
} else {
  Success "PostgreSQL already installed"
}

# Start Postgres service (Windows service installed by the PostgreSQL installer)
$pgService = Get-Service -Name "postgresql*" -ErrorAction SilentlyContinue | Select-Object -First 1
if ($pgService) {
  if ($pgService.Status -ne "Running") {
    Info "Starting PostgreSQL service '$($pgService.Name)'..."
    Start-Service $pgService.Name
    Start-Sleep 2
  } else {
    Success "PostgreSQL service already running"
  }
} else {
  Warn "No PostgreSQL Windows service found — assuming it's already running or managed manually."
}

# Create database
Info "Creating database 'docrag' (skips if already exists)..."
$dbExists = & $psql -U postgres -lqt 2>&1 | Select-String "docrag"
if (-not $dbExists) {
  & $createdb -U postgres docrag 2>&1 | Out-Null
  if ($LASTEXITCODE -ne 0) {
    # Try without -U (trust auth)
    & $createdb docrag 2>&1 | Out-Null
  }
}
Success "Database ready"

# ── 6. Environment file ────────────────────────────────────────────────────────
$envFile = "apps\api\.env"
if (-not (Test-Path $envFile)) {
  Info "Creating apps\api\.env from example..."
  Copy-Item "apps\api\.env.example" $envFile
}

# Read current key
$currentKey = (Get-Content $envFile | Where-Object { $_ -match "^GROQ_API_KEY=" }) -replace "^GROQ_API_KEY=",""
if (-not $currentKey -or $currentKey -eq "your-groq-api-key-here") {
  Write-Host ""
  Write-Host "Get a free API key at: https://console.groq.com -> API Keys" -ForegroundColor Yellow
  $groqKey = Read-Host "Enter your Groq API key"
  if (-not $groqKey) {
    Warn "No key entered — add it later in apps\api\.env"
  } else {
    (Get-Content $envFile) -replace "^GROQ_API_KEY=.*", "GROQ_API_KEY=$groqKey" | Set-Content $envFile
    Success "Groq API key saved"
  }
} else {
  Success "Groq API key already set"
}

# Set DATABASE_URL for Windows (postgres user with no password by default)
$dbUrl = "postgresql://postgres@localhost:5432/docrag"
(Get-Content $envFile) -replace "^DATABASE_URL=.*", "DATABASE_URL=$dbUrl" | Set-Content $envFile

# Web env
if (-not (Test-Path "apps\web\.env.local")) {
  Copy-Item "apps\web\.env.example" "apps\web\.env.local"
}

# ── 7. Node dependencies ───────────────────────────────────────────────────────
Info "Installing Node dependencies..."
pnpm install
Success "Dependencies installed"

# ── 8. Prisma migration ────────────────────────────────────────────────────────
Info "Running database migrations..."
Set-Location apps\api
pnpm db:migrate
Set-Location ..\..
Success "Database migrated"

# ── 9. Start ChromaDB ──────────────────────────────────────────────────────────
$chromaRunning = $false
try {
  $resp = Invoke-WebRequest -Uri "http://localhost:8000/api/v1/heartbeat" -UseBasicParsing -TimeoutSec 2
  if ($resp.StatusCode -eq 200) { $chromaRunning = $true }
} catch {}

if ($chromaRunning) {
  Success "ChromaDB already running"
} else {
  Info "Starting ChromaDB..."
  $chromaJob = Start-Process -FilePath $python `
    -ArgumentList "-m", "uvicorn", "chromadb.app:app", "--host", "localhost", "--port", "8000" `
    -WindowStyle Hidden -PassThru
  Start-Sleep 5
  try {
    $resp = Invoke-WebRequest -Uri "http://localhost:8000/api/v1/heartbeat" -UseBasicParsing -TimeoutSec 3
    if ($resp.StatusCode -eq 200) { Success "ChromaDB running (PID $($chromaJob.Id))" }
  } catch {
    Warn "ChromaDB may not have started — check if port 8000 is free."
  }
}

# ── 10. Start dev servers ──────────────────────────────────────────────────────
Write-Host ""
Write-Host "Starting dev servers..." -ForegroundColor Cyan
Write-Host "  API  -> http://localhost:4000" -ForegroundColor Green
Write-Host "  Web  -> http://localhost:3000" -ForegroundColor Green
Write-Host ""
Write-Host "Press Ctrl+C to stop." -ForegroundColor Yellow
Write-Host ""

pnpm dev
