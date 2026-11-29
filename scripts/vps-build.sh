#!/usr/bin/env bash
# Low-memory production build for 2–4GB VPS hosts.
# Usage (from app root): bash scripts/vps-build.sh
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

echo "=== Memory before build ==="
free -h || true
echo

SWAP_TOTAL_KB="$(awk '/SwapTotal/ {print $2}' /proc/meminfo 2>/dev/null || echo 0)"
if [[ "${SWAP_TOTAL_KB:-0}" -lt 1048576 ]]; then
  echo "WARNING: less than 1GB swap. On 2–4GB VPS hosts, add swap first:"
  echo "  sudo fallocate -l 2G /swapfile || sudo dd if=/dev/zero of=/swapfile bs=1M count=2048"
  echo "  sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile"
  echo
fi

# Free RAM held by the running app (build + serve on the same box).
if command -v pm2 >/dev/null 2>&1; then
  echo "Stopping pm2 apps to free RAM…"
  pm2 stop nxrent-app 2>/dev/null || true
  pm2 stop all 2>/dev/null || true
fi

# Stale .next can inflate peak memory.
rm -rf .next

export NXRENT_BUILD_CPUS="${NXRENT_BUILD_CPUS:-1}"
export NXRENT_BUILD_HEAP="${NXRENT_BUILD_HEAP:-1280}"
export NXRENT_WEBPACK_BUILD_WORKER="${NXRENT_WEBPACK_BUILD_WORKER:-0}"
# Explicitly leave webpack cache off (next.config default).
unset NXRENT_WEBPACK_CACHE || true

echo "=== Building with heap=${NXRENT_BUILD_HEAP} cpus=${NXRENT_BUILD_CPUS} worker=${NXRENT_WEBPACK_BUILD_WORKER} ==="
npm run build

echo
echo "=== Memory after build ==="
free -h || true
echo "Done. Restart with: pm2 restart nxrent-app"
