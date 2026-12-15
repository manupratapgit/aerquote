#!/usr/bin/env bash
# Copy the app's env vars from .env.local to Vercel (Production and Preview) without printing any value.
# Skips CLI-only secrets. Sets the demo budget to 300000 and the upload limit to 4 MB (Vercel caps request bodies).
set -euo pipefail
cd "$(dirname "$0")/.."
[ -f .env.local ] || { echo ".env.local not found"; exit 1; }
[ -d .vercel ] || { echo "Run 'npx vercel link' first"; exit 1; }

get() { grep -E "^$1=" .env.local | head -1 | cut -d= -f2-; }
[ -n "$(get DEMO_PASSWORD)" ] || { echo "Set DEMO_PASSWORD in .env.local first (the deployed demo must be gated)"; exit 1; }

APP_VARS="ANTHROPIC_API_KEY ANTHROPIC_MODEL_EXTRACT ANTHROPIC_MODEL_CHAT ANTHROPIC_MODEL_LIGHT SUPABASE_URL SUPABASE_SERVICE_ROLE_KEY SUPABASE_ANON_KEY DEMO_MODE FX_USD_INR FX_RATE_DATE DEMO_PASSWORD"
put() { # name value
  for env in production preview; do
    npx vercel env rm "$1" "$env" --yes >/dev/null 2>&1 || true
    printf '%s' "$2" | npx vercel env add "$1" "$env" >/dev/null 2>&1 || { echo "  failed: $1 ($env)"; exit 1; }
  done
  echo "  set $1"
}
for v in $APP_VARS; do
  val="$(get "$v")"
  [ -n "$val" ] && put "$v" "$val" || echo "  skipped $v (empty)"
done
put DAILY_TOKEN_BUDGET 300000
put NEXT_PUBLIC_UPLOAD_LIMIT_MB 4
echo "Done. Not copied (CLI only): SUPABASE_ACCESS_TOKEN, SUPABASE_DB_PASSWORD, SUPABASE_PROJECT_REF."
