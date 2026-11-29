#!/usr/bin/env bash
# Single /api/cron/* call. Loads .env the same way as run-all-crons.sh.
# Example: bash scripts/run-one-cron.sh autopay

set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
# shellcheck source=scripts/cron-load-env.sh
source "${ROOT}/scripts/cron-load-env.sh"

slug="${1:-}"
if [[ -z "$slug" ]]; then
  echo "Usage: run-one-cron.sh <slug>  e.g. autopay" >&2
  exit 1
fi
if [[ ! "$slug" =~ ^[a-z0-9-]+$ ]]; then
  echo "[nxrent-cron] ERROR: invalid cron slug: ${slug}" >&2
  exit 1
fi

SECRET="$(nxrent_cron_resolve_secret "$ROOT" || true)"
if [[ -z "${SECRET:-}" ]]; then
  echo "[nxrent-cron] ERROR: NXRENT_CRON_SECRET missing in ${ROOT}/.env" >&2
  exit 1
fi

BASE_URL="${NXRENT_APP_URL:-https://nxrent.com}"

# Avoid overlapping calls when a prior request runs long. Database leases still
# protect each handler; this lock also prevents duplicate host requests.
if command -v flock >/dev/null 2>&1; then
  LOCK_FILE="${TMPDIR:-/tmp}/nxrent-cron-${slug}.lock"
  exec 9>"${LOCK_FILE}"
  if ! flock -n 9; then
    echo "[nxrent-cron] SKIP: ${slug} is already running"
    exit 0
  fi
fi

response_file="$(mktemp)"
trap 'rm -f "${response_file}"' EXIT

echo "[$(date -u +"%Y-%m-%dT%H:%M:%SZ")] START ${slug}"

http_code="$(curl --silent --show-error --fail-with-body \
  --retry 2 \
  --retry-delay 2 \
  --retry-connrefused \
  --connect-timeout 10 \
  --max-time 120 \
  -X POST "${BASE_URL}/api/cron/${slug}" \
  -H "Authorization: Bearer ${SECRET}" \
  -H "Content-Type: application/json" \
  -o "${response_file}" \
  -w "%{http_code}")" || {
    status=$?
    echo "[nxrent-cron] FAIL: ${slug} request failed (exit ${status})" >&2
    if [[ -s "${response_file}" ]]; then
      head -c 1000 "${response_file}" >&2
      echo >&2
    fi
    exit "${status}"
  }

if [[ -s "${response_file}" ]]; then
  head -c 1000 "${response_file}"
  echo
fi

echo "[$(date -u +"%Y-%m-%dT%H:%M:%SZ")] DONE ${slug} (HTTP ${http_code})"
