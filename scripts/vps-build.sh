#!/usr/bin/env bash
# Faster production build for NXRENT Properties (p.nxrent.com).
# Usage (from app root): bash scripts/vps-build.sh
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

echo "=== Memory before build ==="
free -h || true
echo

SWAP_TOTAL_KB="$(awk '/SwapTotal/ {print $2}' /proc/meminfo 2>/dev/null || echo 0)"
if [[ "${SWAP_TOTAL_KB:-0}" -lt 1048576 ]]; then
  echo "WARNING: less than 1GB swap. On 2–4GB VPS hosts, add swap first."
  echo
fi

# Free RAM from this app only (do not stop salon/demo).
if command -v pm2 >/dev/null 2>&1; then
  echo "Stopping Properties PM2 process…"
  pm2 stop p-nxrent-com 2>/dev/null || true
  pm2 stop nxrent-p 2>/dev/null || true
fi

# Fresh .next cuts peak RAM; set NXRENT_KEEP_NEXT=1 for faster incremental rebuilds.
if [[ "${NXRENT_KEEP_NEXT:-0}" != "1" ]]; then
  rm -rf .next
fi

export NXRENT_BUILD_CPUS="${NXRENT_BUILD_CPUS:-2}"
export NXRENT_BUILD_HEAP="${NXRENT_BUILD_HEAP:-1536}"
export NXRENT_WEBPACK_BUILD_WORKER="${NXRENT_WEBPACK_BUILD_WORKER:-0}"
export NXRENT_SKIP_TS_BUILD="${NXRENT_SKIP_TS_BUILD:-1}"
unset NXRENT_WEBPACK_CACHE || true

echo "=== Building Properties (heap=${NXRENT_BUILD_HEAP} cpus=${NXRENT_BUILD_CPUS} skipTs=${NXRENT_SKIP_TS_BUILD}) ==="
npm run build

echo
echo "=== Memory after build ==="
free -h || true
echo "Done. Restart with: pm2 restart p-nxrent-com"
