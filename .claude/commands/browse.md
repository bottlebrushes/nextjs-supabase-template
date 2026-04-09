Browse: $ARGUMENTS

## Instructions

Use the Playwright browser tool (`scripts/browser.js`) to open a real browser, navigate to pages, interact with elements, and see what's on screen.

### Setup (first time only)

Check if `scripts/node_modules/playwright` exists. If not, run:

```bash
cd scripts && npm install
```

### Authentication

If you need to log into the app:

1. Generate a magic link using the Supabase admin API:

```bash
source .env.local
RESPONSE=$(curl -s -X POST "${NEXT_PUBLIC_SUPABASE_URL}/auth/v1/admin/generate_link" \
  -H "Authorization: Bearer ${SUPABASE_SERVICE_ROLE_KEY}" \
  -H "apikey: ${SUPABASE_SERVICE_ROLE_KEY}" \
  -H "Content-Type: application/json" \
  -d '{"type":"magiclink","email":"__ADMIN_EMAIL__"}')
HASHED_TOKEN=$(echo "$RESPONSE" | python3 -c "import json,sys;print(json.load(sys.stdin)['hashed_token'])")
node scripts/browser.js navigate "http://localhost:3000/auth/confirm?token_hash=${HASHED_TOKEN}&type=magiclink"
```

2. Session persists across commands — no need to re-login

### Available commands

```bash
node scripts/browser.js navigate <url>           # go to URL
node scripts/browser.js click "<text|selector>"   # click by visible text or CSS selector
node scripts/browser.js fill "<selector>" "<text>" # fill an input field
node scripts/browser.js select "<selector>" "<val>" # select dropdown
node scripts/browser.js hover "<text|selector>"   # hover over element
node scripts/browser.js press "<key>"             # keyboard key (Enter, Tab, etc.)
node scripts/browser.js scroll down 500           # scroll down/up
node scripts/browser.js wait "<selector>"         # wait for element
node scripts/browser.js eval "<javascript>"       # run JS in page
node scripts/browser.js screenshot                # capture current page
node scripts/browser.js back                      # go back in history
node scripts/browser.js clear                     # wipe session data
```

Every command prints a screenshot path. Read the screenshot file to see what's on screen.

Works on any website — the app, Slack, GitHub, etc.

### Your task

$ARGUMENTS
