#!/usr/bin/env bash
set -euo pipefail

mkdir -p backups
STAMP=$(date +%Y%m%d_%H%M%S)
source .env

docker compose exec -T postgres pg_dump -U "${POSTGRES_USER:-livechat}" "${POSTGRES_DB:-livechat}" | gzip > "backups/db_${STAMP}.sql.gz"
echo "Database backup saved to backups/db_${STAMP}.sql.gz"
