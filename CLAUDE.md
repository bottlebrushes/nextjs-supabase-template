# Git Workflow

- IMPORTANT Commit changes after completing each feature
- Use descriptive commit messages
- IMPORTANT Always run linters before committing
- IMPORTANT Always pull the most recent branch before making any changes
- this project uses pnpm
- NEVER run `pnpm build` directly (the pre-push hook handles builds)
- NEVER run `pnpm dev` unless explicitly told to (e.g., by the user or by a skill like `/test`)
- IMPORTANT: Never use `--no-verify` to bypass pre-push hooks during promotion or deployment. If the hook fails, fix the error first — even if it's pre-existing on the target branch.

## Branching Strategy

- **dev** is the default branch for all feature work — PRs target dev
- **staging** is the release candidate — only production-ready code lives here
- **main** is production — staging merges to main via `/ship`
- Flow: feature branches → dev → staging → main
- IMPORTANT: Always cut feature branches from `dev` (`git checkout dev && git pull && git checkout -b my-feature`), never from `main` or `staging`
- IMPORTANT: When creating PRs, always verify the base branch is `dev`, not `staging` or `main`
- After every deploy (staging → main), a GitHub Action auto-merges `main` back into `dev` to prevent drift (see `.github/workflows/sync-main-to-dev.yml`)
- IMPORTANT: Only promote to staging when the feature is tested on dev and ready for production
- IMPORTANT: Never merge WIP or experimental features directly to staging
- Use `/pr` to create and merge a PR to dev
- Use `/promote` to move a tested feature from dev → staging
- Use `/deploy y` to deploy staging → main
- Use `/ship y` to do all three in one command (feature → dev → staging → main)

## Branch Hygiene

- IMPORTANT: Always push your branch to remote (`git push -u origin <branch>`) after your first commit
- IMPORTANT: After a PR is merged, delete the local branch: `git branch -D <branch>`
- IMPORTANT: If you abandon work on a branch, either delete it or push it with a clear "abandoned" commit message — never leave unpushed local-only branches
- Run `git sweep` periodically to clean up local branches whose remotes were deleted after PR merge
- Do NOT create new branches to redo work that exists on another branch — check existing branches first

## Test Plans (Enforced by Hooks)

Three PreToolUse hooks on `gh pr create` enforce this workflow. **All three artifacts must exist and pass validation before a PR can be created.**

### Step 1: Write test plan → `test-plans/<branch-name>.md`

- IMPORTANT: Before creating a PR, you MUST write an exhaustive test plan
- Hook 1 (shell script) blocks PR creation if this file is missing or has <10 lines
- The test plan file must contain:
  - **Summary**: What changed and why
  - **Prerequisites**: Env setup, test data, login steps, etc.
  - **Test scenarios**: Step-by-step manual tests covering happy paths and edge cases, with expected results for each step
  - **Regression areas**: Existing functionality that could break
- Always print the test plan filepath after writing it so the user can find/share it

### Step 2: Execute tests → `test-plans/<branch-name>-results.md`

- IMPORTANT: After writing the test plan, call the `/test` skill via a subagent to execute the test scenarios
- The subagent should fix any bugs it encounters during testing and write results to `test-plans/<branch-name>-results.md`
- Hook 2 (Haiku agent) reads the results file and validates it contains genuine test output: dates, ≥5 concrete test steps with pass/fail, specific UI elements/pages referenced, and an overall PASS verdict
- Fabricated or minimal stub results will be rejected

### Step 3: Review tests → `test-plans/<branch-name>-review.md`

- IMPORTANT: After test execution, spawn a review subagent to analyze the test results
- The review subagent must read `test-plans/<branch-name>-results.md` and write a review to `test-plans/<branch-name>-review.md` containing:
  - **Skipped/blocked analysis**: Which tests were skipped and why, or explicit confirmation that none were skipped
  - **Coverage gaps**: Untested paths or edge cases, or confirmation that coverage is adequate
  - **Execution quality**: Any hiccups, flaky steps, retries, or infrastructure issues encountered
  - **Verdict**: Explicit `APPROVED` or `NEEDS_WORK` with rationale
- Hook 3 (Haiku agent) reads the review file and validates it references specific test steps from the results, includes all required sections, and has an APPROVED verdict
- If verdict is NEEDS_WORK, fix issues and re-run the pipeline

### PR description

- IMPORTANT: Include a condensed test plan summary under a `## Test Plan` heading in the PR description body

# Environment Variables

- The `.env.local` file is located at the project root
- IMPORTANT: Ensure `SUPABASE_DB_PASSWORD` is set for migration scripts

# Database Schema

- The database schema documentation is at `__SCHEMA_DOCS_PATH__`
- IMPORTANT: After applying any migration (via `pnpm supabase db push` or similar), you MUST update the schema docs to reflect the changes
- Migration files are located in `supabase/migrations/`
- IMPORTANT: A PreToolUse hook automatically backs up the database (schema + data) before any `supabase db push` or `supabase migration` command. Backups are stored in `supabase/backups/` with timestamps. Only the 5 most recent are kept.
- To manually back up: `./scripts/backup-db.sh`
- To restore from backup: `psql "$DATABASE_URL" < supabase/backups/<timestamp>_schema.sql && psql "$DATABASE_URL" < supabase/backups/<timestamp>_data.sql`
- IMPORTANT: Migration filenames MUST use the full 14-digit timestamp format: `YYYYMMDDHHMMSS_description.sql` (e.g. `20260221143500_add_sending_schedule.sql`). Never use the short 8-digit format. This is enforced by hooks at both file-write time and commit time — commits with short-format migration filenames will be blocked.
- Migrations are automatically applied to the correct Supabase environment at each pipeline stage:
  - `/pr` → applies to dev
  - `/promote` → applies to staging
  - `/deploy` → applies to prod
  - `/ship` → applies at each stage
- To manually apply migrations: `./scripts/apply-migrations.sh <dev|staging|prod>`
- IMPORTANT: Never let code that references new columns/tables ship without the migration being applied.

## Writing Idempotent Migrations

All migrations MUST be idempotent (safe to re-run) so partial failures don't leave the database in an unrecoverable state. Use these patterns:

- Tables: `CREATE TABLE IF NOT EXISTS`
- Columns: `ALTER TABLE ... ADD COLUMN IF NOT EXISTS`
- Indexes: `CREATE INDEX IF NOT EXISTS`
- Functions: `CREATE OR REPLACE FUNCTION`
- Triggers: `DROP TRIGGER IF EXISTS ... ; CREATE TRIGGER ...`
- RLS Policies: wrap in `DO $$ BEGIN CREATE POLICY ...; EXCEPTION WHEN duplicate_object THEN NULL; END $$;`
- Drop NOT NULL: check `information_schema.columns` for `is_nullable = 'NO'` before altering
- Publications: wrap in `DO $$ BEGIN ALTER PUBLICATION ... ADD TABLE ...; EXCEPTION WHEN duplicate_object THEN NULL; END $$;`

# Code Search & Navigation

## Default Workflow (IMPORTANT — follow this order)

When exploring or understanding code, ALWAYS start with Serena's symbolic tools before falling back to Read or Grep:

1. **Map the file first**: `get_symbols_overview(relative_path="path/to/file.ts")`
   - This gives you every function, class, type, and variable with locations
   - NEVER do multiple Read calls on the same file to find functions

2. **Read specific symbols**: `find_symbol(name_path="handleRegenerate", include_body=True)`
   - Use this instead of Read with line offsets
   - Use `depth=1` without `include_body` to list a class/object's members first

3. **Trace references**: `find_referencing_symbols(symbol_name="fetchCampaignStats")`
   - Use instead of grep when you want to know WHERE and HOW a symbol is used
   - Returns structured results with surrounding context

4. **Edit with symbols**: Use `replace_symbol_body` for replacing entire functions, `insert_after_symbol` / `insert_before_symbol` for adding new code

## Semantic Search (load grepai EARLY)

At the START of any exploration task, load grepai:

```
ToolSearch(query="grepai search")
```

Then use `grepai_search` for conceptual questions like:

- "how does email regeneration work in review mode"
- "where is the pending_review status set"
- "rate limiting logic for email sends"

IMPORTANT: Use grepai INSTEAD OF multiple grep searches when you don't know exact symbol names or need to understand a flow across files.

## Grep (last resort for code search)

Only use Grep for exact string matching:

- Specific error messages, config keys, import paths
- NOT for understanding code flows or finding related logic

# Browser Automation (Visual Verification)

Agents can use `scripts/browser.js` to open a real browser, navigate websites, interact with elements, and visually verify pages.

## Screenshot Policy

- During `/test` runs: NEVER use the Read tool on `.png` or `.jpg` screenshot files — accumulated images bloat context and cause "image dimension limit" crashes. Use the QA agent (`scripts/qa-agent/run.ts`) which uses Gemini to analyze screenshots and returns text-only summaries.
- During normal conversation (e.g., `/browse`, user-shared screenshots, one-off checks): reading images with the Read tool is fine.

## Setup (one-time per workspace)

```bash
cd scripts && npm install
```

Chromium must be installed: `npx playwright install chromium`

## Usage

```bash
node scripts/browser.js navigate "https://example.com"   # go to URL
node scripts/browser.js click "Sign In"                   # click by text
node scripts/browser.js fill "#email" "user@example.com"  # fill input
node scripts/browser.js screenshot                        # capture current page
node scripts/browser.js scroll down 500                   # scroll the page
node scripts/browser.js eval "document.title"             # run JS
node scripts/browser.js clear                             # wipe session data
```

Every command outputs a screenshot path.

## Key details

- Sessions persist between commands (cookies/localStorage saved in `.context/browser-data/`)
- Last visited URL auto-restores so you can click/interact without re-navigating
- Works on any website (the app, Slack, GitHub, etc.)
- Run `node scripts/browser.js help` for all commands

<!-- PROJECT-SPECIFIC: Add your project-specific CLAUDE.md content below this line -->
