#!/bin/bash
# PreToolUse hook: Block `vercel env add` if value isn't piped via printf '%s'
# Prevents trailing newline corruption in Vercel environment variables.

CMD=$(cat /dev/stdin | python3 -c "import sys,json; print(json.load(sys.stdin).get('tool_input',{}).get('command',''))" 2>/dev/null)

# Only check the part of the command that contains `vercel env add`
if echo "$CMD" | grep -qE 'echo\s.*\|\s*vercel\s+env\s+add'; then
  echo "BLOCKED: Do not use echo to pipe values to 'vercel env add' — it adds a trailing newline that corrupts the value. Use: printf '%s' \"value\" | vercel env add VAR_NAME environment"
  exit 2
fi

if ! echo "$CMD" | grep -qE "printf\s+'%s'\s|printf\s+\"%s\"\s"; then
  echo "BLOCKED: You must pipe values using printf '%s' to avoid trailing newlines. Use: printf '%s' \"value\" | vercel env add VAR_NAME environment"
  exit 2
fi

exit 0
