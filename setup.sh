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

# ── Detect OS ──────────────────────────────────────────────────────────────────
OS="unknown"
if [[ "$OSTYPE" == "darwin"* ]]; then
  OS="mac"
elif [[ "$OSTYPE" == "linux-gnu"* ]]; then
  OS="linux"
  if command -v apt-get &>/dev/null; then
    DISTRO="debian"
  elif command -v dnf &>/dev/null; then
    DISTRO="fedora"
  else
    error "Unsupported Linux distro. Install Node 20+, Python 3.11, and PostgreSQL 16 manually, then re-run."
  fi
else
  error "Unsupported OS: $OSTYPE. On Windows, run setup.bat instead."
fi

success "Detected OS: $OS"

# ── 1. Package manager + base deps ────────────────────────────────────────────
if [[ "$OS" == "mac" ]]; then
  if ! command -v brew &>/dev/null; then
    info "Installing Homebrew..."
    /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
    # Add brew to PATH for Apple Silicon
    eval "$(/opt/homebrew/bin/brew shellenv)" 2>/dev/null || true
  else
    success "Homebrew already installed"
  fi
fi

if [[ "$OS" == "linux" && "$DISTRO" == "debian" ]]; then
  info "Updating apt..."
  sudo apt-get update -qq
fi

# ── 2. Node.js 20+ ─────────────────────────────────────────────────────────────
install_node() {
  if [[ "$OS" == "mac" ]]; then
    brew install node
  elif [[ "$DISTRO" == "debian" ]]; then
    curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
    sudo apt-get install -y nodejs
  elif [[ "$DISTRO" == "fedora" ]]; then
    curl -fsSL https://rpm.nodesource.com/setup_20.x | sudo bash -
    sudo dnf install -y nodejs
  fi
}

if ! command -v node &>/dev/null; then
  info "Installing Node.js 20..."
  install_node
else
  NODE_VER=$(node -e "process.stdout.write(process.versions.node.split('.')[0])")
  if [ "$NODE_VER" -lt 20 ]; then
    info "Upgrading Node.js to 20+ (found v$NODE_VER)..."
    install_node
  else
    success "Node.js $(node --version) already installed"
  fi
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
for candidate in python3.11 /opt/homebrew/opt/python@3.11/bin/python3.11 python3 python; do
  if command -v "$candidate" &>/dev/null; then
    VER=$("$candidate" --version 2>&1 | grep -oE '3\.(11|12|13)')
    if [[ -n "$VER" ]]; then
      PYTHON="$candidate"
      break
    fi
  fi
done

if [[ -z "$PYTHON" ]]; then
  info "Installing Python 3.11..."
  if [[ "$OS" == "mac" ]]; then
    brew install python@3.11
    PYTHON="/opt/homebrew/opt/python@3.11/bin/python3.11"
  elif [[ "$DISTRO" == "debian" ]]; then
    sudo apt-get install -y python3.11 python3.11-venv python3-pip
    PYTHON="python3.11"
  elif [[ "$DISTRO" == "fedora" ]]; then
    sudo dnf install -y python3.11 python3-pip
    PYTHON="python3.11"
  fi
else
  success "Python found: $PYTHON ($($PYTHON --version))"
fi

PIP="$PYTHON -m pip"

# ── 5. ChromaDB ────────────────────────────────────────────────────────────────
if ! $PYTHON -c "import chromadb" &>/dev/null; then
  info "Installing ChromaDB..."
  $PIP install chromadb fastapi uvicorn opentelemetry-instrumentation-fastapi --quiet
else
  success "ChromaDB already installed"
fi

$PYTHON -c "import fastapi" &>/dev/null || \
  $PIP install fastapi uvicorn opentelemetry-instrumentation-fastapi --quiet

# ── 6. PostgreSQL 16 ───────────────────────────────────────────────────────────
PSQL=""
CREATEDB=""

find_pg_binaries() {
  for candidate in psql /opt/homebrew/opt/postgresql@16/bin/psql /usr/lib/postgresql/16/bin/psql; do
    if command -v "$candidate" &>/dev/null || [[ -f "$candidate" ]]; then
      PSQL="$candidate"
      CREATEDB="$(dirname $candidate)/createdb"
      return
    fi
  done
}

find_pg_binaries

if [[ -z "$PSQL" ]]; then
  info "Installing PostgreSQL 16..."
  if [[ "$OS" == "mac" ]]; then
    brew install postgresql@16
    brew services start postgresql@16
    sleep 2
    PSQL="/opt/homebrew/opt/postgresql@16/bin/psql"
    CREATEDB="/opt/homebrew/opt/postgresql@16/bin/createdb"
  elif [[ "$DISTRO" == "debian" ]]; then
    sudo apt-get install -y postgresql postgresql-contrib
    sudo systemctl enable postgresql
    sudo systemctl start postgresql
    PSQL="psql"
    CREATEDB="createdb"
  elif [[ "$DISTRO" == "fedora" ]]; then
    sudo dnf install -y postgresql-server postgresql-contrib
    sudo postgresql-setup --initdb
    sudo systemctl enable postgresql
    sudo systemctl start postgresql
    PSQL="psql"
    CREATEDB="createdb"
  fi
else
  success "PostgreSQL already installed"
fi

# Start Postgres if not running (macOS)
if [[ "$OS" == "mac" ]]; then
  if ! brew services list 2>/dev/null | grep -q "postgresql@16.*started"; then
    info "Starting PostgreSQL..."
    brew services start postgresql@16
    sleep 2
  else
    success "PostgreSQL already running"
  fi
fi

# Start Postgres if not running (Linux)
if [[ "$OS" == "linux" ]]; then
  if ! pg_isready &>/dev/null 2>&1; then
    info "Starting PostgreSQL..."
    sudo systemctl start postgresql
    sleep 2
  else
    success "PostgreSQL already running"
  fi
fi

# Create database
info "Creating database 'docrag' (skips if already exists)..."
if [[ "$OS" == "mac" ]]; then
  "$PSQL" -c "SELECT 1" docrag &>/dev/null || \
    "$(dirname $PSQL)/createdb" docrag 2>/dev/null || true
elif [[ "$OS" == "linux" ]]; then
  sudo -u postgres psql -c "SELECT 1" docrag &>/dev/null || \
    sudo -u postgres createdb docrag 2>/dev/null || true
fi
success "Database ready"

# ── 7. Environment files ───────────────────────────────────────────────────────
ENV_FILE="apps/api/.env"
if [[ ! -f "$ENV_FILE" ]]; then
  info "Creating apps/api/.env from example..."
  cp apps/api/.env.example "$ENV_FILE"
fi

# Prompt for Groq key
CURRENT_KEY=$(grep "^GROQ_API_KEY=" "$ENV_FILE" | cut -d= -f2)
if [[ -z "$CURRENT_KEY" || "$CURRENT_KEY" == "your-groq-api-key-here" ]]; then
  echo ""
  echo -e "${YELLOW}Get a free API key at: https://console.groq.com → API Keys${RESET}"
  read -rp "$(echo -e "${BOLD}Enter your Groq API key: ${RESET}")" GROQ_KEY
  if [[ -z "$GROQ_KEY" ]]; then
    warn "No key entered — add it later in apps/api/.env"
  else
    sed -i.bak "s|^GROQ_API_KEY=.*|GROQ_API_KEY=$GROQ_KEY|" "$ENV_FILE" && rm -f "$ENV_FILE.bak"
    success "Groq API key saved"
  fi
else
  success "Groq API key already set"
fi

# Set DATABASE_URL for the current user/OS
CURRENT_USER=$(whoami)
if [[ "$OS" == "mac" ]]; then
  DB_URL="postgresql://$CURRENT_USER@localhost:5432/docrag"
else
  # Linux Postgres typically uses the postgres superuser
  DB_URL="postgresql://postgres@localhost:5432/docrag"
fi
sed -i.bak "s|^DATABASE_URL=.*|DATABASE_URL=$DB_URL|" "$ENV_FILE" && rm -f "$ENV_FILE.bak"

if [[ ! -f "apps/web/.env.local" ]]; then
  cp apps/web/.env.example apps/web/.env.local
fi

# ── 8. Node dependencies ───────────────────────────────────────────────────────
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

pnpm dev
