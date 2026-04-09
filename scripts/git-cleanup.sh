#!/bin/bash
# Git branch cleanup — run periodically to prevent orphaned branches
# Usage: ./scripts/git-cleanup.sh [--dry-run]

set -euo pipefail

DRY_RUN=false
[[ "${1:-}" == "--dry-run" ]] && DRY_RUN=true

echo "=== Fetching and pruning remote refs ==="
git fetch --all --prune

# 1. Branches whose remote was deleted (merged via PR)
echo ""
echo "=== Branches with deleted remotes ==="
GONE_BRANCHES=$(git branch -vv | grep ': gone]' | awk '{print $1}')
if [[ -z "$GONE_BRANCHES" ]]; then
  echo "(none)"
else
  echo "$GONE_BRANCHES"
  if [[ "$DRY_RUN" == false ]]; then
    echo "$GONE_BRANCHES" | xargs git branch -D
    echo "✓ Deleted"
  else
    echo "(dry run — would delete these)"
  fi
fi

# 2. Branches fully merged into staging
echo ""
echo "=== Branches merged into staging ==="
MERGED=$(git branch --merged staging | grep -v '^\*' | grep -v -E '^\s*(staging|main)$' || true)
if [[ -z "$MERGED" ]]; then
  echo "(none)"
else
  echo "$MERGED"
  if [[ "$DRY_RUN" == false ]]; then
    echo "$MERGED" | xargs git branch -D
    echo "✓ Deleted"
  else
    echo "(dry run — would delete these)"
  fi
fi

# 3. Warn about unpushed branches
echo ""
echo "=== WARNING: Local branches with no remote (unpushed work) ==="
git branch -vv | grep -v '\[origin/' | grep -v '^\*' | grep -v '(/Users' || echo "(none)"

# 4. Warn about branches ahead of remote
echo ""
echo "=== WARNING: Branches with unpushed commits ==="
git branch -vv | grep 'ahead' | grep -v ': gone' || echo "(none)"

echo ""
echo "=== Done ==="
