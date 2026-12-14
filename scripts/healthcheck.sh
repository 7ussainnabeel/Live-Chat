#!/usr/bin/env bash
set -euo pipefail

curl -fsS http://localhost/api/health
echo ""
echo "Health check passed!"
