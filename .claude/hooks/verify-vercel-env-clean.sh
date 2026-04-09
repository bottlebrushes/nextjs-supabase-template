#!/bin/bash
# PostToolUse hook: After `vercel env add`, verify the stored value has no trailing newline.
# Extracts the var name and environment from the command, pulls the env, and checks.

PROJECT_CWD="__REPO_PATH__"

CMD=$(cat /dev/stdin | python3 -c "import sys,json; print(json.load(sys.stdin).get('tool_input',{}).get('command',''))" 2>/dev/null)

# Extract var name and environment from: ... vercel env add VAR_NAME environment ...
PARSED=$(echo "$CMD" | grep -oE 'vercel\s+env\s+add\s+\S+\s+\S+' | head -1)
VAR_NAME=$(echo "$PARSED" | awk '{print $4}')
ENV_NAME=$(echo "$PARSED" | awk '{print $5}')

if [ -z "$VAR_NAME" ] || [ -z "$ENV_NAME" ]; then
  echo "Could not parse var name/environment from command — manually verify the env var has no trailing newline."
  exit 0
fi

# Strip any --flags from ENV_NAME
ENV_NAME=$(echo "$ENV_NAME" | sed 's/^--.*//')
if [ -z "$ENV_NAME" ]; then
  exit 0
fi

TMPFILE=$(mktemp /tmp/vercel-env-verify-XXXXXX)
vercel env pull "$TMPFILE" --cwd "$PROJECT_CWD" --environment "$ENV_NAME" 2>&1 > /dev/null

VALUE=$(grep "^${VAR_NAME}=" "$TMPFILE" 2>/dev/null | head -1)
rm -f "$TMPFILE"

if [ -z "$VALUE" ]; then
  echo "Could not find $VAR_NAME in $ENV_NAME env — verify manually."
  exit 0
fi

# Check for trailing newline inside the quoted value (shows as literal \n before closing quote)
if echo "$VALUE" | grep -qE '\\n"$'; then
  echo "CORRUPTED: $VAR_NAME in $ENV_NAME has a trailing newline! Remove and re-add it with: printf '%s' \"value\" | vercel env add $VAR_NAME $ENV_NAME --cwd $PROJECT_CWD"
  exit 0
fi

echo "Verified: $VAR_NAME in $ENV_NAME is clean (no trailing newline)."
exit 0
