#!/usr/bin/env bash
# Reconcile provider status, then process due renter recovery messages.
# Panel schedule: */5 * * * *

set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
failures=0

if ! bash "${ROOT}/scripts/run-one-cron.sh" reconcile-stripe-payments; then
  failures=$((failures + 1))
fi

if ! bash "${ROOT}/scripts/run-one-cron.sh" failed-payment-recovery; then
  failures=$((failures + 1))
fi

if ! bash "${ROOT}/scripts/run-one-cron.sh" flush-deferred-sms; then
  failures=$((failures + 1))
fi

if ! bash "${ROOT}/scripts/run-one-cron.sh" flush-property-notice-emails; then
  failures=$((failures + 1))
fi

if (( failures > 0 )); then
  echo "[payment-recovery] ${failures} job(s) failed" >&2
  exit 1
fi
