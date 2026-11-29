#!/usr/bin/env bash
# =============================================================================
# NXRENT - single cron entry: run all scheduled jobs via HTTP (/api/cron/*)
# =============================================================================
# Panel / VPS (daily):
#   bash /var/www/nxrent/nxrent-app/scripts/run-all-crons.sh
# Schedule: 0 6 * * *
#
# Requires NXRENT_CRON_SECRET in .env (same as the running app). Job list is
# read from lib/cron-registry.ts (DAILY_CRON_BUNDLE) - add jobs there only.
# =============================================================================

set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
# shellcheck source=scripts/cron-load-env.sh
source "${ROOT}/scripts/cron-load-env.sh"

SECRET="$(nxrent_cron_resolve_secret "$ROOT" || true)"
if [[ -z "${SECRET:-}" ]]; then
  echo "[nxrent-cron] ERROR: NXRENT_CRON_SECRET is missing in ${ROOT}/.env" >&2
  echo "[nxrent-cron] Add it to .env, then restart the app." >&2
  exit 1
fi

export NXRENT_CRON_SECRET="$SECRET"
stamp() { date -u +"%Y-%m-%dT%H:%M:%SZ"; }

BUNDLE_FILE="$(mktemp)"
trap 'rm -f "${BUNDLE_FILE}"' EXIT
(cd "${ROOT}" && npx tsx scripts/cron-daily-bundle.ts) > "${BUNDLE_FILE}"
CRON_COUNT=$(wc -l < "${BUNDLE_FILE}" | tr -d ' ')

echo "======================================================================"
echo "[$(stamp)] NXRENT cron run starting - ${CRON_COUNT} jobs"
echo "======================================================================"

completed=0
failed=0
while IFS=$'\t' read -r slug label; do
  [[ -n "${slug}" ]] || continue
  echo "[$(stamp)] ${label} (/api/cron/${slug})"
  if bash "${ROOT}/scripts/run-one-cron.sh" "${slug}"; then
    completed=$((completed + 1))
  else
    failed=$((failed + 1))
    echo "[nxrent-cron] ERROR: ${label} failed; continuing with the remaining jobs" >&2
  fi
done < "${BUNDLE_FILE}"

echo "======================================================================"
echo "[$(stamp)] NXRENT cron run complete - ${completed} succeeded, ${failed} failed"
echo "======================================================================"

if (( failed > 0 )); then
  exit 1
fi
