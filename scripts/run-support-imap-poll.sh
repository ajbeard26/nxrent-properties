#!/usr/bin/env bash
# Poll the support inbox every five minutes for ticket replies.

set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
bash "${ROOT}/scripts/run-one-cron.sh" support-inbound-imap
