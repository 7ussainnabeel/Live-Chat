#!/usr/bin/env bash
set -euo pipefail

git pull --ff-only || true
docker compose build
docker compose up -d --remove-orphans
./scripts/healthcheck.sh
