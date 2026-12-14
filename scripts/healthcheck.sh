#!/usr/bin/env bash
set -euo pipefail

WEB_PORT=80
if [ -f .env ]; then
  ENV_WEB_PORT=$(grep '^WEB_PORT=' .env | cut -d= -f2- || true)
  if [ -n "$ENV_WEB_PORT" ]; then
    WEB_PORT="$ENV_WEB_PORT"
  fi
fi

URL="http://localhost:${WEB_PORT}/api/health"
MAX_ATTEMPTS=30
ATTEMPT=1

while [ "$ATTEMPT" -le "$MAX_ATTEMPTS" ]; do
  if curl -fsS "$URL" >/dev/null 2>&1; then
    curl -fsS "$URL"
    echo ""
    echo "Health check passed on port ${WEB_PORT}!"
    exit 0
  fi
  echo "Waiting for backend/web to become ready (${ATTEMPT}/${MAX_ATTEMPTS})..."
  sleep 2
  ATTEMPT=$((ATTEMPT + 1))
done

echo "ERROR: Health check failed after $((MAX_ATTEMPTS * 2))s at $URL"
docker compose ps || docker-compose ps || true
docker compose logs --tail=30 backend web || docker-compose logs --tail=30 backend web || true
exit 1
