#!/usr/bin/env bash
# Pre-commit hook: validates that staged migration files use 14-digit timestamps.
# Expected format: YYYYMMDDHHMMSS_description.sql (e.g. 20260402183000_add_feature.sql)

MIGRATIONS=$(git diff --cached --name-only --diff-filter=ACR | grep '^supabase/migrations/' || true)

if [ -z "$MIGRATIONS" ]; then
  exit 0
fi

ERRORS=""
while IFS= read -r file; do
  basename=$(basename "$file")
  if ! echo "$basename" | grep -qE '^[0-9]{14}_.*\.sql$'; then
    ERRORS="${ERRORS}\n  - ${basename}"
  fi
done <<< "$MIGRATIONS"

if [ -n "$ERRORS" ]; then
  echo "BLOCKED: Migration filenames must use full 14-digit timestamp (YYYYMMDDHHMMSS_description.sql)."
  echo -e "Invalid files:${ERRORS}"
  exit 2
fi

exit 0
