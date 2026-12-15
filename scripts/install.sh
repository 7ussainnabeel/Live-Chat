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

  for pkg in curl git openssl; do
    if ! command -v "$pkg" >/dev/null 2>&1; then
      echo "Installing $pkg..."
      $SUDO apt-get install -y "$pkg"
    fi
  done

  if ! dpkg -s ca-certificates >/dev/null 2>&1; then
    echo "Installing ca-certificates..."
    $SUDO apt-get install -y ca-certificates
  fi

  if ! command -v node >/dev/null 2>&1 || [ "$(node -v | sed 's/v//' | cut -d. -f1)" -lt 20 ]; then
    echo "Installing Node.js 22 LTS..."
    if [ -n "$SUDO" ]; then
      curl -fsSL https://deb.nodesource.com/setup_22.x | $SUDO -E bash -
    else
      curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
    fi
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
WAHA_DASH_PASS_RAND=$(openssl rand -hex 16)
WAHA_SWAGGER_PASS_RAND=$(openssl rand -hex 16)

if [ ! -f "$ROOT_DIR/waha/.env" ]; then
  cp "$ROOT_DIR/waha/.env.example" "$ROOT_DIR/waha/.env"
  sed -i.bak "s/change_me_waha_api_key/$WAHA_KEY_RAND/" "$ROOT_DIR/waha/.env"
  sed -i.bak "s/change_me_waha_dashboard_password/$WAHA_DASH_PASS_RAND/" "$ROOT_DIR/waha/.env"
  sed -i.bak "s/change_me_waha_swagger_password/$WAHA_SWAGGER_PASS_RAND/" "$ROOT_DIR/waha/.env"
  rm -f "$ROOT_DIR/waha/.env.bak"
  echo "Created waha/.env with generated WAHA_API_KEY, Dashboard & Swagger passwords"
else
  WAHA_KEY_RAND=$(grep '^WAHA_API_KEY=' "$ROOT_DIR/waha/.env" | cut -d= -f2- || echo "$WAHA_KEY_RAND")
  if ! grep -q '^WAHA_DASHBOARD_USERNAME=' "$ROOT_DIR/waha/.env"; then
    echo "WAHA_DASHBOARD_USERNAME=admin" >> "$ROOT_DIR/waha/.env"
  fi
  if ! grep -q '^WAHA_DASHBOARD_PASSWORD=' "$ROOT_DIR/waha/.env"; then
    echo "WAHA_DASHBOARD_PASSWORD=$WAHA_DASH_PASS_RAND" >> "$ROOT_DIR/waha/.env"
  fi
  if ! grep -q '^WHATSAPP_SWAGGER_USERNAME=' "$ROOT_DIR/waha/.env"; then
    echo "WHATSAPP_SWAGGER_USERNAME=admin" >> "$ROOT_DIR/waha/.env"
  fi
  if ! grep -q '^WHATSAPP_SWAGGER_PASSWORD=' "$ROOT_DIR/waha/.env"; then
    echo "WHATSAPP_SWAGGER_PASSWORD=$WAHA_SWAGGER_PASS_RAND" >> "$ROOT_DIR/waha/.env"
  fi
  echo "waha/.env already exists (ensured Dashboard & Swagger credentials)"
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

# Auto-detect if host port 80 is already in use and fallback WEB_PORT to 8080
CURRENT_WEB_PORT=$(grep '^WEB_PORT=' "$ROOT_DIR/.env" | cut -d= -f2- || echo "80")
if [ "$CURRENT_WEB_PORT" = "80" ]; then
  if (command -v ss >/dev/null 2>&1 && ss -tuln | grep -q ':80 ') || (command -v lsof >/dev/null 2>&1 && lsof -iTCP:80 -sTCP:LISTEN >/dev/null 2>&1); then
    echo "Port 80 is already in use on this host — configuring WEB_PORT=8080 in .env"
    if grep -q '^WEB_PORT=' "$ROOT_DIR/.env"; then
      sed -i.bak 's/^WEB_PORT=.*/WEB_PORT=8080/' "$ROOT_DIR/.env"
      rm -f "$ROOT_DIR/.env.bak"
    else
      echo "WEB_PORT=8080" >> "$ROOT_DIR/.env"
    fi
  fi
fi

# ----------------------------------------------------------------------------
# 4. Install workspace Node.js dependencies & build shared/backend/web/widget
# ----------------------------------------------------------------------------
echo "[4/5] Installing Node.js workspace dependencies..."
ELECTRON_SKIP_BINARY_DOWNLOAD=1 npm install --workspace=@livechat/shared --workspace=@livechat/backend --no-audit --no-fund --loglevel=error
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
if ! $COMPOSE_CMD up -d; then
  echo "ERROR: Docker Compose failed to start. Recent backend logs:"
  $COMPOSE_CMD logs --tail=50 backend || true
  exit 1
fi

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

WEB_PORT="${WEB_PORT:-80}"
if [ "$WEB_PORT" = "80" ]; then
  HOST_PORT_SUFFIX=""
else
  HOST_PORT_SUFFIX=":${WEB_PORT}"
fi

CREDENTIALS_FILE="$ROOT_DIR/credentials"
EXPIRES_AT=$(date -u -d "+30 days" "+%Y-%m-%d %H:%M:%S UTC" 2>/dev/null || date -u -v+30d "+%Y-%m-%d %H:%M:%S UTC")

# Detect machine LAN IP and Public IP
if [ "$OS" = "Darwin" ]; then
  MACHINE_IP=$(ipconfig getifaddr en0 2>/dev/null || ipconfig getifaddr en1 2>/dev/null || ifconfig | awk '/inet / && $2 != "127.0.0.1" {print $2; exit}' || echo "127.0.0.1")
else
  MACHINE_IP=$(hostname -I 2>/dev/null | awk '{print $1}' || ip route get 1.1.1.1 2>/dev/null | awk '{print $7; exit}' || echo "127.0.0.1")
fi
PUBLIC_IP=$(curl -fsS --max-time 3 https://api.ipify.org 2>/dev/null || echo "Unavailable")

cat > "$CREDENTIALS_FILE" <<EOF
====================================================================
 OmniChat AI — Service Credentials & Connection Details
====================================================================
 IMPORTANT SECURITY NOTICE:
 Save these credentials in a secure place (such as a password manager).
 This file ($CREDENTIALS_FILE) will be AUTOMATICALLY DELETED after 30 days
 (scheduled deletion after: $EXPIRES_AT).
====================================================================

--- Machine Network ---
Local / LAN IP:      ${MACHINE_IP}
Public IP:           ${PUBLIC_IP}

--- Application & API Endpoints ---
Web Workspace:       http://${MACHINE_IP}${HOST_PORT_SUFFIX}  (or http://localhost${HOST_PORT_SUFFIX})
Backend REST API:    http://${MACHINE_IP}${HOST_PORT_SUFFIX}/api
Health Check:        http://${MACHINE_IP}${HOST_PORT_SUFFIX}/api/health
WebSocket (WS):      ws://${MACHINE_IP}${HOST_PORT_SUFFIX}/ws
Live-Chat Widget:    http://${MACHINE_IP}${HOST_PORT_SUFFIX}/widget.js
Public API URL:      ${PUBLIC_API_URL:-http://${MACHINE_IP}${HOST_PORT_SUFFIX}}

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
Dashboard User:      ${WAHA_DASHBOARD_USERNAME:-admin}
Dashboard Password:  ${WAHA_DASHBOARD_PASSWORD}
Swagger User:        ${WHATSAPP_SWAGGER_USERNAME:-admin}
Swagger Password:    ${WHATSAPP_SWAGGER_PASSWORD}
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

# ANSI colors for terminal output (plain text remains in $CREDENTIALS_FILE)
C_RESET='\033[0m'
C_BOLD='\033[1m'
C_CYAN='\033[1;36m'
C_GREEN='\033[1;32m'
C_YELLOW='\033[1;33m'
C_MAGENTA='\033[1;35m'
C_RED='\033[1;31m'
C_BLUE='\033[1;34m'

echo ""
echo -e "${C_GREEN}====================================================================${C_RESET}"
echo -e "${C_GREEN} OmniChat AI — Service Credentials & Connection Details${C_RESET}"
echo -e "${C_GREEN}====================================================================${C_RESET}"
echo -e "${C_RED} IMPORTANT SECURITY NOTICE:${C_RESET}"
echo -e "${C_YELLOW} Save these credentials in a secure place (such as a password manager).${C_RESET}"
echo -e "${C_YELLOW} File: ${C_BOLD}$CREDENTIALS_FILE${C_RESET}${C_YELLOW} (chmod 600)${C_RESET}"
echo -e "${C_YELLOW} Automatically deleted after 30 days (${EXPIRES_AT}).${C_RESET}"
echo ""
echo -e "${C_CYAN}--- Machine Network ---${C_RESET}"
echo -e " Local / LAN IP:      ${C_BOLD}${MACHINE_IP}${C_RESET}"
echo -e " Public IP:           ${C_BOLD}${PUBLIC_IP}${C_RESET}"
echo ""
echo -e "${C_CYAN}--- Application & API Endpoints ---${C_RESET}"
echo -e " Web Workspace:       ${C_BLUE}http://${MACHINE_IP}${HOST_PORT_SUFFIX}${C_RESET}  (or http://localhost${HOST_PORT_SUFFIX})"
echo -e " Backend REST API:    ${C_BLUE}http://${MACHINE_IP}${HOST_PORT_SUFFIX}/api${C_RESET}"
echo -e " Health Check:        ${C_BLUE}http://${MACHINE_IP}${HOST_PORT_SUFFIX}/api/health${C_RESET}"
echo -e " WebSocket (WS):      ${C_BLUE}ws://${MACHINE_IP}${HOST_PORT_SUFFIX}/ws${C_RESET}"
echo -e " Live-Chat Widget:    ${C_BLUE}http://${MACHINE_IP}${HOST_PORT_SUFFIX}/widget.js${C_RESET}"
echo -e " Public API URL:      ${C_BLUE}${PUBLIC_API_URL:-http://${MACHINE_IP}${HOST_PORT_SUFFIX}}${C_RESET}"
echo ""
echo -e "${C_CYAN}--- PostgreSQL (pgvector) ---${C_RESET}"
echo -e " Host (Docker):       ${C_BOLD}postgres:5432${C_RESET}"
echo -e " Database:            ${C_BOLD}${POSTGRES_DB:-livechat}${C_RESET}"
echo -e " Username:            ${C_BOLD}${POSTGRES_USER:-livechat}${C_RESET}"
echo -e " Password:            ${C_MAGENTA}${POSTGRES_PASSWORD}${C_RESET}"
echo -e " DATABASE_URL:        ${C_MAGENTA}${DATABASE_URL}${C_RESET}"
echo ""
echo -e "${C_CYAN}--- Redis ---${C_RESET}"
echo -e " Host (Docker):       ${C_BOLD}redis:6379${C_RESET}"
echo -e " REDIS_URL:           ${C_BOLD}${REDIS_URL:-redis://redis:6379}${C_RESET}"
echo ""
echo -e "${C_CYAN}--- Security & Encryption Keys ---${C_RESET}"
echo -e " JWT_SECRET:          ${C_MAGENTA}${JWT_SECRET}${C_RESET}"
echo -e " ENCRYPTION_KEY:      ${C_MAGENTA}${ENCRYPTION_KEY}${C_RESET}"
echo ""
echo -e "${C_CYAN}--- WAHA (Self-Hosted WhatsApp) ---${C_RESET}"
echo -e " Dashboard URL:       ${C_BLUE}http://${MACHINE_IP}:${WAHA_PORT:-3000}/dashboard${C_RESET}"
echo -e " Swagger / API URL:   ${C_BLUE}http://${MACHINE_IP}:${WAHA_PORT:-3000}${C_RESET}"
echo -e " Internal Docker URL: ${C_BLUE}http://waha:3000${C_RESET} (use this in Integrations UI)"
echo -e " WAHA_API_KEY:        ${C_MAGENTA}${WAHA_API_KEY}${C_RESET}"
echo -e " Dashboard User:      ${C_BOLD}${WAHA_DASHBOARD_USERNAME:-admin}${C_RESET}"
echo -e " Dashboard Password:  ${C_MAGENTA}${WAHA_DASHBOARD_PASSWORD}${C_RESET}"
echo -e " Swagger User:        ${C_BOLD}${WHATSAPP_SWAGGER_USERNAME:-admin}${C_RESET}"
echo -e " Swagger Password:    ${C_MAGENTA}${WHATSAPP_SWAGGER_PASSWORD}${C_RESET}"
echo -e " Engine:              ${C_BOLD}${WHATSAPP_DEFAULT_ENGINE:-NOWEB}${C_RESET}"
echo -e " Sessions Folder:     ${C_BOLD}$ROOT_DIR/waha/sessions${C_RESET}"
echo ""
echo -e "${C_CYAN}--- Users & Initial Super Admin ---${C_RESET}"
echo -e " No default hardcoded admin user is created for security."
echo -e " Create your Super Admin & Organization at:"
echo -e "   Web UI:  ${C_BLUE}http://${MACHINE_IP}${C_RESET} (click 'Create Workspace')"
echo -e "   API:     ${C_BLUE}POST http://${MACHINE_IP}/api/auth/register${C_RESET}"
echo ""
echo -e "${C_CYAN}--- Config Files ---${C_RESET}"
echo -e " Main env:            ${C_BOLD}$ROOT_DIR/.env${C_RESET}"
echo -e " WAHA env:            ${C_BOLD}$ROOT_DIR/waha/.env${C_RESET}"
echo -e "${C_GREEN}====================================================================${C_RESET}"
