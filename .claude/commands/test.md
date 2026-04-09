Visually test: $ARGUMENTS

## Instructions

You are a QA planner and evaluator. You coordinate testing by generating test plans and delegating ALL browser interaction to the Gemini actor script, one step at a time. You NEVER call `scripts/browser.js` directly. You NEVER read screenshot files. You ONLY interact with the browser through the QA agent script.

**IMPORTANT:** All testing runs against the local dev server. Never use production or staging URLs.

### Step 0: Setup

**0a. Install QA agent dependencies:**

```bash
npm install --prefix "$(pwd)/scripts"
```

**0b. Find or start the dev server:**

Scan for a running Next.js dev server. Check a wide range of ports since other dev servers may occupy lower ones:

```bash
for port in $(seq 3000 3010); do
  if curl -s -o /dev/null -w "%{http_code}" "http://localhost:$port" 2>/dev/null | grep -q "200\|302\|307"; then
    echo "DEV_SERVER_PORT=$port"
    break
  fi
done
```

- If a port is found, use that port as `BASE_URL=http://localhost:<port>` for the rest of the test.
- If **no** dev server is found, start one:

```bash
pnpm dev &
```

Then wait for it to be ready (check every 2 seconds, up to 30 seconds):

```bash
for i in $(seq 1 15); do
  for port in $(seq 3000 3010); do
    if curl -s -o /dev/null -w "%{http_code}" "http://localhost:$port" 2>/dev/null | grep -q "200\|302\|307"; then
      echo "DEV_SERVER_PORT=$port"
      break 2
    fi
  done
  sleep 2
done
```

If still no server after 30 seconds, tell the user and stop.

**IMPORTANT:** Remember the port you found — use `http://localhost:<port>` as `BASE_URL` throughout all subsequent steps.

### Step 1: Log in to dev server

Log in as `__ADMIN_EMAIL__` (or the user specified in the task) on the **local dev server**.

**1a. Read Supabase credentials from the project-level `.env.local`:**

```bash
ENV_FILE="$(pwd)/.env.local" && \
export $(grep -E '^(NEXT_PUBLIC_SUPABASE_URL|SUPABASE_SERVICE_ROLE_KEY)=' "$ENV_FILE" | sed 's/"//g' | xargs) && \
echo "SUPABASE_URL=$NEXT_PUBLIC_SUPABASE_URL"
```

**1b. Generate a magic link token** (replace `<USER_EMAIL>`):

```bash
RESPONSE=$(curl -s -X POST "${NEXT_PUBLIC_SUPABASE_URL}/auth/v1/admin/generate_link" \
  -H "Authorization: Bearer ${SUPABASE_SERVICE_ROLE_KEY}" \
  -H "apikey: ${SUPABASE_SERVICE_ROLE_KEY}" \
  -H "Content-Type: application/json" \
  -d '{"type":"magiclink","email":"<USER_EMAIL>"}') && \
HASHED_TOKEN=$(echo "$RESPONSE" | python3 -c "import json,sys;print(json.load(sys.stdin)['hashed_token'])") && \
echo "HASHED_TOKEN=$HASHED_TOKEN"
```

**1c. Navigate the browser to the `/auth/confirm` route:**

```bash
node scripts/browser.js navigate "<BASE_URL>/auth/confirm?token_hash=<HASHED_TOKEN>&type=magiclink"
```

Replace `<BASE_URL>` with the dev server URL from Step 0 and `<HASHED_TOKEN>` with the value from step 1b.

**1d. Verify login by running a QA agent step:**

```bash
npx tsx scripts/qa-agent/run.ts '{"step_id":"login-verify","instruction":"Take a screenshot and verify the current page","expected_outcome":"Dashboard page with sidebar navigation (not the login page)","criticality":"blocking"}'
```

### Step 2: Generate test plan

Think about what needs testing for: **$ARGUMENTS**

Create a numbered list of test steps. Each step needs:

- **instruction**: A clear, specific browser action
- **expected_outcome**: What should be visible after the action
- **criticality**: `blocking` (stops testing if failed), `major` (important but continue), or `minor` (nice-to-have)

Order blocking steps before steps that depend on them. **Use the `BASE_URL` you discovered in Step 0** for all URLs.

### Step 3: Execute one step at a time

For each step, construct a TestStep JSON and run it via Bash:

```bash
npx tsx scripts/qa-agent/run.ts '{"step_id":"1","instruction":"Navigate to <BASE_URL>/dashboard","expected_outcome":"Dashboard page loads","criticality":"blocking"}'
```

The script returns a JSON `StepResult` with a text-only `page_summary`. Read the output carefully.

**ABSOLUTE RULES:**

- **NEVER call `node scripts/browser.js` directly** for ANY step after login. The QA agent is the ONLY interface to the browser during testing.
- **NEVER read `.png` or `.jpg` screenshot files** with the Read tool.
- **NEVER use `browser.js eval` to inspect the page** as a workaround.
- ONLY use `npx tsx scripts/qa-agent/run.ts` for all browser interaction during test steps
- ALWAYS use the actual `BASE_URL` from Step 0 — never hardcode a port

**WHEN THE QA AGENT FAILS:**

1. **Retry with a simpler instruction.** Break the step into smaller pieces.
2. **Retry with different selectors.** Try exact visible button text, or a different CSS selector.
3. **After 3 retries on the same step, mark it as BLOCKED** and move to the next step.

### Step 4: Evaluate after each step

After reading each StepResult:

- If `status` is `"error"` or `"failed"` AND `criticality` was `"blocking"` → **STOP** testing
- If `status` is `"failed"` but criticality is `"major"` or `"minor"` → note the issue, continue
- You may adapt remaining steps based on what was observed

### Step 4b: Fix bugs as you find them

When a test reveals a **product bug** (not a test infrastructure issue):

1. Fix the bug in the app code
2. Re-run the failing step to verify the fix
3. Note the fix in test results
4. Continue testing

### Step 4c: Fix test infrastructure — MANDATORY

When a test step fails due to an **infrastructure issue** (not a product bug), you MUST fix the test tooling before moving on.

1. Diagnose WHY the command failed
2. Fix the relevant file(s): `scripts/qa-agent/browser-driver.ts`, `scripts/qa-agent/actor.ts`, `scripts/qa-agent/run.ts`, `scripts/browser.js`
3. Re-run the failing test step to verify the fix
4. Continue testing

Commit infrastructure fixes separately from product bug fixes.

### Step 5: Final coverage evaluation (max 2 rounds)

After all original test steps are executed, evaluate coverage:

1. Review the original test plan, results, and changed source files
2. Identify untested branches, error paths, edge cases
3. Execute additional test steps for testable gaps (max 2 rounds)

### Step 6: Report

1. **Write `.context/test-results.md`** with: date, overall result (PASS/FAIL), step counts, results table, coverage assessment, bugs found/fixed
2. **If infrastructure improvements were made**, create a file in `scripts/qa-agent/test-improvements/` named `YYYY-MM-DDTHHMM-short-description.md`
3. **Present full summary in chat**

### Step 7: Cleanup

```bash
lsof -ti:$DEV_SERVER_PORT | xargs kill 2>/dev/null; echo "Dev server stopped"
node scripts/browser.js clear
pkill -f "chromium.*--user-data-dir=$(pwd)/.context/browser-data" 2>/dev/null; echo "Browser cleaned up"
```
