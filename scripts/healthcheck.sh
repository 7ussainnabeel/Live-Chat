#!/usr/bin/env bash
set -euo pipefail

WEB_PORT=80
if [ -f .env ]; then
  ENV_WEB_PORT=$(grep '^WEB_PORT=' .env | cut -d= -f2- || true)
  if [ -n "$ENV_WEB_PORT" ]; then
    WEB_PORT="$ENV_WEB_PORT"
  fi
fi

curl -fsS "http://localhost:${WEB_PORT}/api/health"
echo ""
echo "Health check passed on port ${WEB_PORT}!"
