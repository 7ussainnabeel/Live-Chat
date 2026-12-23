#!/usr/bin/env bash
set -euo pipefail

git fetch origin
git pull --ff-only origin main || git reset --hard origin/main
docker compose build
docker compose up -d --remove-orphans
./scripts/healthcheck.sh
