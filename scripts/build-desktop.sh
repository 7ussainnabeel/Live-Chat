#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

echo "Building shared & web frontend..."
npm run build:shared
npm run build:web

rm -rf apps/desktop/web-dist
cp -r apps/web/dist apps/desktop/web-dist

echo "Building desktop TypeScript..."
npm run build:desktop

TARGET="${1:-all}"
case "$TARGET" in
  mac)   npm run package:mac --workspace=@livechat/desktop ;;
  win)   npm run package:win --workspace=@livechat/desktop ;;
  linux) npm run package:linux --workspace=@livechat/desktop ;;
  all)
    npm run package:mac --workspace=@livechat/desktop
    npm run package:win --workspace=@livechat/desktop
    ;;
  *)
    echo "Usage: ./scripts/build-desktop.sh [mac|win|linux|all]"
    exit 1
    ;;
esac

echo "Desktop installers generated in apps/desktop/release/"
ls -lh apps/desktop/release/
