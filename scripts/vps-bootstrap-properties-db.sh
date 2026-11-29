#!/usr/bin/env bash
# Run on the VPS after DATABASE_URL points at p_nxrent_com_next_db.
set -euo pipefail
cd "$(dirname "$0")/.."

echo "==> Prisma push (Properties DB)"
npx prisma db push

echo "==> Seed Properties owner (ADMIN_EMAIL / ADMIN_BOOTSTRAP_PASSWORD)"
npx prisma db seed

echo "Done. Sign in at https://p.nxrent.com/p/owner/login"
