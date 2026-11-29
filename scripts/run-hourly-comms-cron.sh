#!/usr/bin/env bash
# Daytime catch-up for reminders. The 15-minute billing script already runs
# tour reminders and support auto-close. This hourly job retries dunning
# stages that the 06:00 bundle missed.
# Panel schedule (optional): 0 * * * *

set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
failures=0

for slug in dunning waitlist-tour-reminders support-auto-close flush-deferred-sms; do
  if ! bash "${ROOT}/scripts/run-one-cron.sh" "${slug}"; then
    failures=$((failures + 1))
  fi
done

if (( failures > 0 )); then
  echo "[hourly-comms] ${failures} job(s) failed" >&2
  exit 1
fi
