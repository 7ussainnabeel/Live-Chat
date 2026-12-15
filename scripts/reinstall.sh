#!/usr/bin/env bash
set -euo pipefail

# ============================================================================
# OmniChat AI — Full Clean Recreate & Reinstall Script (Linux)
# Tears down containers, volumes, generated envs, WAHA sessions, and
# dependencies, then runs scripts/install.sh from a clean state.
# Usage:
#   bash scripts/reinstall.sh        # Prompts for confirmation
#   bash scripts/reinstall.sh -y     # Non-interactive (auto-confirm)
# ============================================================================

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
cd "$ROOT_DIR"

AUTO_YES=false
if [ "${1:-}" = "-y" ] || [ "${1:-}" = "--yes" ]; then
  AUTO_YES=true
fi

C_RESET='\033[0m'
C_RED='\033[1;31m'
C_YELLOW='\033[1;33m'
C_CYAN='\033[1;36m'
C_GREEN='\033[1;32m'

echo -e "${C_RED}====================================================${C_RESET}"
echo -e "${C_RED} OmniChat AI — Full Clean Recreate & Reinstall${C_RESET}"
echo -e "${C_RED}====================================================${C_RESET}"
echo -e "${C_YELLOW}WARNING: This will permanently delete:${C_RESET}"
echo "  - All Docker containers, networks, and volumes (Postgres DB, Redis, uploads)"
echo "  - .env, waha/.env, waha/sessions, and credentials"
echo "  - node_modules and compiled build outputs"
echo ""

if [ "$AUTO_YES" != true ]; then
  read -r -p "Are you sure you want to wipe and recreate everything? [y/N] " REPLY
  case "$REPLY" in
    [yY][eE][sS]|[yY]) ;;
    *)
      echo "Aborted."
      exit 0
      ;;
  esac
fi

echo -e "${C_CYAN}[1/3] Stopping and removing Docker containers & volumes...${C_RESET}"
if docker compose version >/dev/null 2>&1; then
  COMPOSE_CMD="docker compose"
elif command -v docker-compose >/dev/null 2>&1; then
  COMPOSE_CMD="docker-compose"
else
  COMPOSE_CMD=""
fi

if [ -n "$COMPOSE_CMD" ]; then
  $COMPOSE_CMD --profile tunnel down -v --remove-orphans || true
fi

echo -e "${C_CYAN}[2/3] Removing generated .env, WAHA sessions, credentials, and builds...${C_RESET}"
rm -rf \
  "$ROOT_DIR/.env" \
  "$ROOT_DIR/waha/.env" \
  "$ROOT_DIR/waha/sessions" \
  "$ROOT_DIR/credentials" \
  "$ROOT_DIR/node_modules" \
  "$ROOT_DIR/packages/shared/dist" \
  "$ROOT_DIR/apps/backend/dist" \
  "$ROOT_DIR/apps/web/dist" \
  "$ROOT_DIR/apps/widget/dist"

echo -e "${C_GREEN}[3/3] Running fresh installation (scripts/install.sh)...${C_RESET}"
exec bash "$SCRIPT_DIR/install.sh"
