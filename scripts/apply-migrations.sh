#!/bin/bash
# Apply pending Supabase migrations to a specific environment.
#
# Usage:
#   ./scripts/apply-migrations.sh <dev|staging|prod>
#
# Uses psql directly instead of `supabase db push` (which hangs).
# Tracks applied migrations in supabase_migrations.schema_migrations.
#
# Exit codes:
#   0 — migrations applied successfully (or none pending)
#   1 — error (invalid args, connection failure, migration failure)

set -euo pipefail

ENV="${1:-}"

# Load environment-specific Supabase config
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
source "$SCRIPT_DIR/supabase-envs.sh" "$ENV"

if [[ "$PROJECT_REF" == __*__ ]]; then
  echo "ERROR: Supabase project ref not configured for $ENV." >&2
  echo "Edit scripts/supabase-envs.sh with your project refs, or re-run bootstrap.sh." >&2
  exit 1
fi

# Load password from .env.local
ENV_FILE=".env.local"
if [[ ! -f "$ENV_FILE" ]]; then
  ENV_FILE="../../../.env.local"
fi
if [[ ! -f "$ENV_FILE" ]]; then
  echo "ERROR: .env.local not found" >&2
  exit 1
fi

DB_PASSWORD=$(grep '^SUPABASE_DB_PASSWORD=' "$ENV_FILE" | cut -d'=' -f2- | tr -d "'\"")
if [[ -z "$DB_PASSWORD" ]]; then
  echo "ERROR: SUPABASE_DB_PASSWORD not found in $ENV_FILE" >&2
  exit 1
fi

ENCODED_PASSWORD=$(python3 -c "import urllib.parse; print(urllib.parse.quote('$DB_PASSWORD', safe=''))")
DB_URL="postgresql://postgres.${PROJECT_REF}:${ENCODED_PASSWORD}@${POOLER_HOST}:5432/postgres"

# Get list of already-applied migration versions from remote
echo "Checking pending migrations for $ENV..."
APPLIED=$(psql "$DB_URL" -t -A -c "SELECT version FROM supabase_migrations.schema_migrations ORDER BY version;" 2>&1)
if [[ $? -ne 0 ]]; then
  echo "ERROR: Could not connect to $ENV database" >&2
  echo "$APPLIED" >&2
  exit 1
fi

# Find local migrations not yet applied
PENDING=()
for file in supabase/migrations/[0-9]*_*.sql; do
  [[ -f "$file" ]] || continue
  VERSION=$(basename "$file" | grep -oE '^[0-9]+')
  if ! echo "$APPLIED" | grep -q "^${VERSION}$"; then
    PENDING+=("$file")
  fi
done

if [[ ${#PENDING[@]} -eq 0 ]]; then
  echo "No pending migrations for $ENV"
  exit 0
fi

echo "Found ${#PENDING[@]} pending migration(s):"
for f in "${PENDING[@]}"; do echo "  $(basename "$f")"; done

# Apply each migration in order
FAILED=false
for file in "${PENDING[@]}"; do
  BASENAME=$(basename "$file")
  VERSION=$(echo "$BASENAME" | grep -oE '^[0-9]+')
  echo "Applying $BASENAME..."

  if psql "$DB_URL" -v ON_ERROR_STOP=1 -c "SET statement_timeout = 0;" -f "$file" 2>&1; then
    # Register in migration history
    psql "$DB_URL" -c "INSERT INTO supabase_migrations.schema_migrations (version) VALUES ('${VERSION}') ON CONFLICT DO NOTHING;" 2>/dev/null
    echo "  OK"
  else
    echo "  FAILED: $BASENAME" >&2
    FAILED=true
    break
  fi
done

if [[ "$FAILED" == true ]]; then
  echo "Migration failed for $ENV" >&2
  exit 1
fi

echo "Migrations applied to $ENV successfully"
