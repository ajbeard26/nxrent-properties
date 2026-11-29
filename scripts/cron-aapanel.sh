#!/usr/bin/env bash
# =============================================================================
# aaPanel (BT Panel) — scheduled jobs for NXrent
# =============================================================================
# In aaPanel: Cron → Add task → Task type: "Shell script"
#
#   Script:   /www/wwwroot/YOUR_DOMAIN/scripts/cron-aapanel.sh
#   Schedule: Minute: 5   Hour: 6   Day/Month/Week: *
#
# Same as run-all-crons.sh (HTTP /api/cron/* batch). Requires NXRENT_CRON_SECRET in .env.
# =============================================================================
set -euo pipefail

ROOT="${APP_ROOT:-$(cd "$(dirname "$0")/.." && pwd)}"
cd "$ROOT"

if [[ ! -f package.json ]]; then
  echo "[nxrent-cron] ERROR: package.json not found in ${ROOT}" >&2
  exit 1
fi

exec bash "${ROOT}/scripts/run-all-crons.sh"
