#!/usr/bin/env bash
# One cron job:  bash /var/www/nxrent/nxrent-app/scripts/cron-call.sh autopay
# Schedule:      */15 * * * *

set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
exec bash "${ROOT}/scripts/run-one-cron.sh" "$@"
