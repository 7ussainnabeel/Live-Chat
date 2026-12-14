#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

OS="$(uname -s)"
echo "=================================================="
echo " OmniChat AI — Full System Installer ($OS)"
echo "=================================================="

require_sudo() {
  if [ "$(id -u)" -ne 0 ] && command -v sudo >/dev/null 2>&1; then
    echo "sudo"
  else
    echo ""
  fi
}

SUDO=$(require_sudo)

# ----------------------------------------------------------------------------
# 1. Install prerequisite system tools (curl, git, openssl, Node.js, Docker)
# ----------------------------------------------------------------------------
install_linux_tools() {
  echo "[1/5] Checking Linux system dependencies..."
  $SUDO apt-get update -y >/dev/null 2>&1 || true

  for pkg in curl git openssl ca-certificates; do
    if ! command -v "$pkg" >/dev/null 2>&1; then
      echo "Installing $pkg..."
      $SUDO apt-get install -y "$pkg"
    fi
  done

  if ! command -v node >/dev/null 2>&1 || [ "$(node -v | sed 's/v//' | cut -d. -f1)" -lt 20 ]; then
    echo "Installing Node.js 22 LTS..."
    curl -fsSL https://deb.nodesource.com/setup_22.x | $SUDO -E bash -
    $SUDO apt-get install -y nodejs
  fi

  if ! command -v docker >/dev/null 2>&1; then
    echo "Installing Docker Engine..."
    curl -fsSL https://get.docker.com | $SUDO sh
    if [ -n "$SUDO" ]; then
      $SUDO usermod -aG docker "$USER" || true
    fi
    $SUDO systemctl enable docker || true
    $SUDO systemctl start docker || true
  fi

  if ! docker compose version >/dev/null 2>&1 && ! command -v docker-compose >/dev/null 2>&1; then
    echo "Installing Docker Compose plugin..."
    $SUDO apt-get install -y docker-compose-plugin
  fi
}

install_macos_tools() {
  echo "[1/5] Checking macOS system dependencies..."
  if ! command -v brew >/dev/null 2>&1; then
    echo "Installing Homebrew..."
    /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
  fi

  for tool in git openssl node; do
    if ! command -v "$tool" >/dev/null 2>&1; then
      echo "Installing $tool via Homebrew..."
      brew install "$tool"
    fi
  done

  if ! command -v docker >/dev/null 2>&1; then
    echo "Installing Docker Desktop via Homebrew..."
    brew install --cask docker
    echo "Please launch Docker Desktop if it is not running yet."
  fi
}

case "$OS" in
  Linux)  install_linux_tools ;;
  Darwin) install_macos_tools ;;
  *)
    echo "Unsupported OS: $OS. Please install Docker, Node.js 20+, Git, and OpenSSL manually."
    exit 1
    ;;
esac

# ----------------------------------------------------------------------------
# 2. Create WAHA folder, sessions directory, and waha/.env
# ----------------------------------------------------------------------------
echo "[2/5] Setting up WAHA directory and environment..."
mkdir -p "$ROOT_DIR/waha/sessions"

WAHA_KEY_RAND=$(openssl rand -hex 24)

if [ ! -f "$ROOT_DIR/waha/.env" ]; then
  cp "$ROOT_DIR/waha/.env.example" "$ROOT_DIR/waha/.env"
  sed -i.bak "s/change_me_waha_api_key/$WAHA_KEY_RAND/" "$ROOT_DIR/waha/.env"
  rm -f "$ROOT_DIR/waha/.env.bak"
  echo "Created waha/.env with generated WAHA_API_KEY"
else
  WAHA_KEY_RAND=$(grep '^WAHA_API_KEY=' "$ROOT_DIR/waha/.env" | cut -d= -f2- || echo "$WAHA_KEY_RAND")
  echo "waha/.env already exists (preserving existing configuration)"
fi

# ----------------------------------------------------------------------------
# 3. Create root .env with generated cryptographic secrets
# ----------------------------------------------------------------------------
echo "[3/5] Configuring root .env..."
if [ ! -f "$ROOT_DIR/.env" ]; then
  cp "$ROOT_DIR/.env.example" "$ROOT_DIR/.env"
  PG_RAND=$(openssl rand -hex 16)
  JWT_RAND=$(openssl rand -hex 32)
  ENC_RAND=$(openssl rand -hex 16)

  sed -i.bak "s/change_me_strong_postgres_password/$PG_RAND/g" "$ROOT_DIR/.env"
  sed -i.bak "s/change_me_to_64_char_random_hex_string/$JWT_RAND/" "$ROOT_DIR/.env"
  sed -i.bak "s/change_me_to_32_byte_encryption_key/$ENC_RAND/" "$ROOT_DIR/.env"
  sed -i.bak "s/change_me_waha_api_key/$WAHA_KEY_RAND/" "$ROOT_DIR/.env"
  rm -f "$ROOT_DIR/.env.bak"
  echo "Created .env with fresh random secrets"
else
  echo ".env already exists (preserving existing secrets)"
fi

# ----------------------------------------------------------------------------
# 4. Install workspace Node.js dependencies & build shared/backend/web/widget
# ----------------------------------------------------------------------------
echo "[4/5] Installing Node.js workspace dependencies..."
ELECTRON_SKIP_BINARY_DOWNLOAD=1 npm install --workspaces --if-present
npm run build:shared
DATABASE_URL="postgresql://livechat:placeholder@localhost:5432/livechat?schema=public" \
  npx prisma generate --schema=apps/backend/prisma/schema.prisma

# ----------------------------------------------------------------------------
# 5. Build and start Docker Compose stack (Postgres, Redis, Backend, Worker, Web, WAHA)
# ----------------------------------------------------------------------------
echo "[5/5] Building and starting Docker services..."
if docker compose version >/dev/null 2>&1; then
  COMPOSE_CMD="docker compose"
else
  COMPOSE_CMD="docker-compose"
fi

$COMPOSE_CMD build
$COMPOSE_CMD up -d

echo "Waiting for services to initialize..."
sleep 10
./scripts/healthcheck.sh

echo ""
echo "=================================================="
echo " Installation Complete!"
echo "=================================================="

# Load generated environment values for display
set -a
# shellcheck disable=SC1091
source "$ROOT_DIR/.env"
# shellcheck disable=SC1091
source "$ROOT_DIR/waha/.env"
set +a

CREDENTIALS_FILE="$ROOT_DIR/credentials"
EXPIRES_AT=$(date -u -d "+30 days" "+%Y-%m-%d %H:%M:%S UTC" 2>/dev/null || date -u -v+30d "+%Y-%m-%d %H:%M:%S UTC")

cat > "$CREDENTIALS_FILE" <<EOF
====================================================================
 OmniChat AI — Service Credentials & Connection Details
====================================================================
 IMPORTANT SECURITY NOTICE:
 Save these credentials in a secure place (such as a password manager).
 This file ($CREDENTIALS_FILE) will be AUTOMATICALLY DELETED after 30 days
 (scheduled deletion after: $EXPIRES_AT).
====================================================================

--- Application & API Endpoints ---
Web Workspace:       http://localhost
Backend REST API:    http://localhost/api
Health Check:        http://localhost/api/health
WebSocket (WS):      ws://localhost/ws
Live-Chat Widget:    http://localhost/widget.js
Public API URL:      ${PUBLIC_API_URL:-http://localhost}

--- PostgreSQL (pgvector) ---
Host (Docker):       postgres:5432
Database:            ${POSTGRES_DB:-livechat}
Username:            ${POSTGRES_USER:-livechat}
Password:            ${POSTGRES_PASSWORD}
DATABASE_URL:        ${DATABASE_URL}

--- Redis ---
Host (Docker):       redis:6379
REDIS_URL:           ${REDIS_URL:-redis://redis:6379}

--- Security & Encryption Keys ---
JWT_SECRET:          ${JWT_SECRET}
ENCRYPTION_KEY:      ${ENCRYPTION_KEY}

--- WAHA (Self-Hosted WhatsApp) ---
Local URL:           http://127.0.0.1:3000
Internal Docker URL: http://waha:3000 (use this in Integrations UI)
WAHA_API_KEY:        ${WAHA_API_KEY}
Engine:              ${WHATSAPP_DEFAULT_ENGINE:-NOWEB}
Sessions Folder:     $ROOT_DIR/waha/sessions

--- Users & Initial Super Admin ---
No default hardcoded admin user is created for security.
Create your Super Admin & Organization at:
  Web UI:  http://localhost (click 'Create Workspace')
  API:     POST http://localhost/api/auth/register

--- Config Files ---
Main env:            $ROOT_DIR/.env
WAHA env:            $ROOT_DIR/waha/.env
EOF

chmod 600 "$CREDENTIALS_FILE"

# Schedule automatic deletion of credentials file after 30 days via cron
CRON_CMD="0 3 * * * find \"$CREDENTIALS_FILE\" -mtime +30 -delete >/dev/null 2>&1"
if command -v crontab >/dev/null 2>&1; then
  (crontab -l 2>/dev/null | grep -vF "$CREDENTIALS_FILE" || true; echo "$CRON_CMD") | crontab - 2>/dev/null || true
fi

cat "$CREDENTIALS_FILE"
echo ""
echo "NOTE: Credentials have been saved to: $CREDENTIALS_FILE (permissions 600)."
echo "      Please save them in a secure place — this file will be deleted after 30 days ($EXPIRES_AT)."
echo "=================================================="
