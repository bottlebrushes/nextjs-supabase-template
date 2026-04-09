#!/bin/bash
# Pre-migration database backup script
# Creates timestamped schema + data dumps before migrations are applied.
# Backups are stored in supabase/backups/ (gitignored).
#
# Usage:
#   ./scripts/backup-db.sh              # interactive
#   ./scripts/backup-db.sh --quiet      # non-interactive (for hooks)
#
# Restore:
#   psql "$DB_URL" < supabase/backups/<timestamp>_schema.sql
#   psql "$DB_URL" < supabase/backups/<timestamp>_data.sql

set -euo pipefail

BACKUP_DIR="supabase/backups"
TIMESTAMP=$(date +%Y%m%d_%H%M%S)
SCHEMA_FILE="${BACKUP_DIR}/${TIMESTAMP}_schema.sql"
DATA_FILE="${BACKUP_DIR}/${TIMESTAMP}_data.sql"
QUIET=false

if [[ "${1:-}" == "--quiet" ]]; then
  QUIET=true
fi

log() {
  if [[ "$QUIET" == false ]]; then
    echo "$1"
  fi
}

# Load config from .env.local (follows symlink)
ENV_FILE=".env.local"
if [[ ! -f "$ENV_FILE" ]]; then
  echo "ERROR: $ENV_FILE not found. SUPABASE_DB_PASSWORD is required." >&2
  exit 1
fi

# Extract project ref from NEXT_PUBLIC_SUPABASE_URL (e.g. https://XYZ.supabase.co -> XYZ)
SUPABASE_URL=$(grep '^NEXT_PUBLIC_SUPABASE_URL=' "$ENV_FILE" | cut -d'=' -f2- | tr -d "'\"")
PROJECT_REF=$(echo "$SUPABASE_URL" | sed -n 's|https://\([^.]*\)\.supabase\.co|\1|p')
if [[ -z "$PROJECT_REF" ]]; then
  echo "ERROR: Could not extract project ref from NEXT_PUBLIC_SUPABASE_URL in $ENV_FILE." >&2
  exit 1
fi

DB_PASSWORD=$(grep '^SUPABASE_DB_PASSWORD=' "$ENV_FILE" | cut -d'=' -f2- | tr -d "'\"")
if [[ -z "$DB_PASSWORD" ]]; then
  echo "ERROR: SUPABASE_DB_PASSWORD not found in $ENV_FILE." >&2
  exit 1
fi

# URL-encode the password (handle special characters)
ENCODED_PASSWORD=$(python3 -c "import urllib.parse; print(urllib.parse.quote('$DB_PASSWORD', safe=''))")

POOLER_HOST=$(grep '^SUPABASE_POOLER_HOST=' "$ENV_FILE" | cut -d'=' -f2- | tr -d "'\"")
POOLER_HOST="${POOLER_HOST:-aws-0-us-west-1.pooler.supabase.com}"

DB_URL="postgresql://postgres.${PROJECT_REF}:${ENCODED_PASSWORD}@${POOLER_HOST}:5432/postgres"

# Find a pg_dump version >= server version (15).
# Homebrew's libpq usually has the latest; fall back to default PATH.
if [[ -x /opt/homebrew/opt/libpq/bin/pg_dump ]]; then
  PG_DUMP=/opt/homebrew/opt/libpq/bin/pg_dump
elif command -v pg_dump >/dev/null 2>&1; then
  PG_DUMP=pg_dump
else
  echo "ERROR: pg_dump not found. Install via: brew install libpq" >&2
  exit 1
fi

mkdir -p "$BACKUP_DIR"

log "Backing up database before migration..."
log "  Using: $($PG_DUMP --version)"
log "  Schema -> $SCHEMA_FILE"

if ! "$PG_DUMP" "$DB_URL" --schema=public --schema-only --no-owner --no-privileges -f "$SCHEMA_FILE" 2>/dev/null; then
  echo "ERROR: Schema backup failed. Aborting." >&2
  rm -f "$SCHEMA_FILE"
  exit 1
fi

log "  Data   -> $DATA_FILE"

if ! "$PG_DUMP" "$DB_URL" --schema=public --data-only --no-owner --no-privileges -f "$DATA_FILE" 2>/dev/null; then
  echo "ERROR: Data backup failed. Schema backup saved at $SCHEMA_FILE" >&2
  exit 1
fi

SCHEMA_SIZE=$(wc -c < "$SCHEMA_FILE" | tr -d ' ')
DATA_SIZE=$(wc -c < "$DATA_FILE" | tr -d ' ')

log "Backup complete (schema: ${SCHEMA_SIZE} bytes, data: ${DATA_SIZE} bytes)"
log ""
log "To restore, run:"
log "  psql \"\$DB_URL\" < $SCHEMA_FILE"
log "  psql \"\$DB_URL\" < $DATA_FILE"

# Keep only the 5 most recent backups (pairs of schema + data files)
BACKUP_COUNT=$(ls -1 "${BACKUP_DIR}"/*_schema.sql 2>/dev/null | wc -l | tr -d ' ')
if [[ "$BACKUP_COUNT" -gt 5 ]]; then
  EXCESS=$((BACKUP_COUNT - 5))
  ls -1t "${BACKUP_DIR}"/*_schema.sql | tail -n "$EXCESS" | while read -r old_schema; do
    old_data="${old_schema/_schema.sql/_data.sql}"
    rm -f "$old_schema" "$old_data"
    log "  Pruned old backup: $(basename "$old_schema")"
  done
fi

echo "DB_BACKUP_OK: ${TIMESTAMP}"
