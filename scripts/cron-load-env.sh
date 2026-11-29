# shellcheck shell=bash
# Source from cron scripts:  source "$(dirname "$0")/cron-load-env.sh"

nxrent_cron_load_env() {
  local root="${1:-}"
  if [[ -z "$root" ]]; then
    root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
  fi

  local f
  for f in "${root}/.env" "${root}/.env.local" "${root}/.env.production"; do
    [[ -f "$f" ]] || continue
    while IFS= read -r line || [[ -n "$line" ]]; do
      line="${line%%$'\r'}"
      line="${line#"${line%%[![:space:]]*}"}"
      [[ -z "$line" || "$line" =~ ^# ]] && continue
      line="${line#export }"
      line="${line#export	}"
      case "$line" in
        NXRENT_CRON_SECRET=*|CRON_SECRET=*|NXRENT_APP_URL=*)
          local key="${line%%=*}"
          key="${key//[[:space:]]/}"
          local val="${line#*=}"
          val="${val#"${val%%[![:space:]]*}"}"
          val="${val%"${val##*[![:space:]]}"}"
          val="${val%\"}"
          val="${val#\"}"
          val="${val%\'}"
          val="${val#\'}"
          export "${key}=${val}"
          ;;
      esac
    done < "$f"
  done
}

# Sets NXRENT_CRON_SECRET / CRON_SECRET; echoes secret to stdout on success.
nxrent_cron_resolve_secret() {
  local root="${1:-}"
  nxrent_cron_load_env "$root"

  local secret="${NXRENT_CRON_SECRET:-${CRON_SECRET:-}}"
  if [[ -n "$secret" ]]; then
    printf '%s' "$secret"
    return 0
  fi

  if command -v node >/dev/null 2>&1 && [[ -f "${root}/scripts/cron-read-secret.cjs" ]]; then
    secret="$(cd "$root" && node "${root}/scripts/cron-read-secret.cjs" 2>/dev/null || true)"
    if [[ -n "$secret" ]]; then
      export NXRENT_CRON_SECRET="$secret"
      printf '%s' "$secret"
      return 0
    fi
  fi

  return 1
}
