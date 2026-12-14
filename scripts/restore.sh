#!/usr/bin/env bash
set -euo pipefail

BACKUP_FILE="${1:?Usage: ./scripts/restore.sh <path-to-db.sql.gz>}"
source .env

gunzip -c "$BACKUP_FILE" | docker compose exec -T postgres psql -U "${POSTGRES_USER:-livechat}" "${POSTGRES_DB:-livechat}"
echo "Restored database from $BACKUP_FILE"
