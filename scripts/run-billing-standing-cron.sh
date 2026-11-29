#!/usr/bin/env bash
# Reconcile owner plan standing, escalate expired payment holds,
# then tour reminders and support auto-close.
# Panel schedule: */15 * * * *

set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
failures=0

for slug in reconcile-billing-standing payment-hold-escalate waitlist-tour-reminders support-auto-close; do
  if ! bash "${ROOT}/scripts/run-one-cron.sh" "${slug}"; then
    failures=$((failures + 1))
  fi
done

if (( failures > 0 )); then
  echo "[billing-standing] ${failures} job(s) failed" >&2
  exit 1
fi
