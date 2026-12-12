#!/usr/bin/env bash
set -e

BOLD="\033[1m"
GREEN="\033[0;32m"
YELLOW="\033[0;33m"
RED="\033[0;31m"
RESET="\033[0m"

info()    { echo -e "${BOLD}→ $1${RESET}"; }
success() { echo -e "${GREEN}✓ $1${RESET}"; }
warn()    { echo -e "${YELLOW}⚠ $1${RESET}"; }
error()   { echo -e "${RED}✗ $1${RESET}"; exit 1; }

echo ""
echo -e "${BOLD}╔══════════════════════════════╗${RESET}"
echo -e "${BOLD}║      docRag — setup          ║${RESET}"
echo -e "${BOLD}╚══════════════════════════════╝${RESET}"
echo ""

# ── 1. Homebrew ────────────────────────────────────────────────────────────────
if ! command -v brew &>/dev/null; then
  info "Installing Homebrew..."
  /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
else
  success "Homebrew already installed"
fi

# ── 2. Node.js ─────────────────────────────────────────────────────────────────
if ! command -v node &>/dev/null; then
  info "Installing Node.js via Homebrew..."
  brew install node
else
  NODE_VER=$(node -e "process.stdout.write(process.versions.node.split('.')[0])")
  if [ "$NODE_VER" -lt 20 ]; then
    error "Node.js 20+ required (found v$NODE_VER). Run: brew upgrade node"
  fi
  success "Node.js $(node --version) already installed"
fi

# ── 3. pnpm ────────────────────────────────────────────────────────────────────
if ! command -v pnpm &>/dev/null; then
  info "Installing pnpm..."
  npm install -g pnpm
else
  success "pnpm $(pnpm --version) already installed"
fi

# ── 4. Python 3.11 ─────────────────────────────────────────────────────────────
PYTHON=""
for candidate in python3.11 /opt/homebrew/opt/python@3.11/bin/python3.11; do
  if command -v "$candidate" &>/dev/null; then
    PYTHON="$candidate"
    break
  fi
done

if [ -z "$PYTHON" ]; then
  info "Installing Python 3.11 via Homebrew..."
  brew install python@3.11
  PYTHON="/opt/homebrew/opt/python@3.11/bin/python3.11"
else
  success "Python 3.11 already installed ($PYTHON)"
fi

PIP="$PYTHON -m pip"

# ── 5. ChromaDB Python package ─────────────────────────────────────────────────
if ! $PYTHON -c "import chromadb" &>/dev/null; then
  info "Installing ChromaDB..."
  $PIP install chromadb fastapi uvicorn opentelemetry-instrumentation-fastapi --quiet
else
  success "ChromaDB already installed"
fi

# Ensure FastAPI + otel are present (may be missing on existing installs)
$PYTHON -c "import fastapi" &>/dev/null || $PIP install fastapi uvicorn opentelemetry-instrumentation-fastapi --quiet

# ── 6. PostgreSQL ──────────────────────────────────────────────────────────────
if ! command -v psql &>/dev/null && ! ls /opt/homebrew/opt/postgresql@16/bin/psql &>/dev/null 2>&1; then
  info "Installing PostgreSQL 16..."
  brew install postgresql@16
else
  success "PostgreSQL already installed"
fi

PSQL=""
for candidate in psql /opt/homebrew/opt/postgresql@16/bin/psql; do
  if command -v "$candidate" &>/dev/null || [ -f "$candidate" ]; then
    PSQL="$candidate"
    break
  fi
done

# Start Postgres if not running
if ! brew services list 2>/dev/null | grep -q "postgresql@16.*started"; then
  info "Starting PostgreSQL..."
  brew services start postgresql@16
  sleep 2
else
  success "PostgreSQL already running"
fi

# Create database (ignore error if it already exists)
info "Creating database 'docrag' (skips if already exists)..."
"$PSQL" -c "SELECT 1" docrag &>/dev/null || \
  /opt/homebrew/opt/postgresql@16/bin/createdb docrag 2>/dev/null || true
success "Database ready"

# ── 7. Environment file ────────────────────────────────────────────────────────
ENV_FILE="apps/api/.env"
if [ ! -f "$ENV_FILE" ]; then
  info "Creating apps/api/.env from example..."
  cp apps/api/.env.example "$ENV_FILE"
fi

# Prompt for Groq key if not set
CURRENT_KEY=$(grep "^GROQ_API_KEY=" "$ENV_FILE" | cut -d= -f2)
if [ -z "$CURRENT_KEY" ] || [ "$CURRENT_KEY" = "your-groq-api-key-here" ]; then
  echo ""
  echo -e "${YELLOW}Get a free API key at: https://console.groq.com → API Keys${RESET}"
  read -rp "$(echo -e "${BOLD}Enter your Groq API key: ${RESET}")" GROQ_KEY
  if [ -z "$GROQ_KEY" ]; then
    warn "No Groq key entered — you can add it later in apps/api/.env"
  else
    # Replace the key in .env
    sed -i.bak "s|^GROQ_API_KEY=.*|GROQ_API_KEY=$GROQ_KEY|" "$ENV_FILE" && rm -f "$ENV_FILE.bak"
    success "Groq API key saved"
  fi
else
  success "Groq API key already set"
fi

# Set DATABASE_URL to use current unix user (no password needed for local Postgres)
CURRENT_USER=$(whoami)
sed -i.bak "s|^DATABASE_URL=.*|DATABASE_URL=postgresql://$CURRENT_USER@localhost:5432/docrag|" "$ENV_FILE" && rm -f "$ENV_FILE.bak"

# Create web .env.local if missing
if [ ! -f "apps/web/.env.local" ]; then
  cp apps/web/.env.example apps/web/.env.local
fi

# ── 8. Install dependencies ────────────────────────────────────────────────────
info "Installing Node dependencies..."
pnpm install
success "Dependencies installed"

# ── 9. Prisma migration ────────────────────────────────────────────────────────
info "Running database migrations..."
cd apps/api && pnpm db:migrate && cd ../..
success "Database migrated"

# ── 10. Start ChromaDB ─────────────────────────────────────────────────────────
if curl -s http://localhost:8000/api/v1/heartbeat &>/dev/null; then
  success "ChromaDB already running"
else
  info "Starting ChromaDB..."
  mkdir -p /tmp/chromadb-data
  nohup $PYTHON -m uvicorn chromadb.app:app \
    --host localhost --port 8000 \
    > /tmp/chromadb.log 2>&1 &
  CHROMA_PID=$!
  sleep 4
  if curl -s http://localhost:8000/api/v1/heartbeat &>/dev/null; then
    success "ChromaDB running (PID $CHROMA_PID)"
  else
    warn "ChromaDB may not have started. Check /tmp/chromadb.log"
  fi
fi

# ── 11. Start dev servers ──────────────────────────────────────────────────────
echo ""
echo -e "${BOLD}Starting dev servers...${RESET}"
echo -e "  API  → ${GREEN}http://localhost:4000${RESET}"
echo -e "  Web  → ${GREEN}http://localhost:3000${RESET}"
echo ""
echo -e "${YELLOW}Press Ctrl+C to stop both servers.${RESET}"
echo ""

# Run both servers in foreground using pnpm's parallel dev script
pnpm dev
