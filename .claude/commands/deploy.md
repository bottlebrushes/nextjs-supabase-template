Deploy staging to production (main): $ARGUMENTS

## REQUIRED: Confirmation check

**This skill requires explicit confirmation to run.** The user must invoke it as `/deploy y`.

Check the `$ARGUMENTS` variable. If it does not contain `y` (case-insensitive), **refuse to run** and respond with:

> ⛔ Production deployment requires confirmation. Run `/deploy y` to proceed.

Do NOT proceed with any of the steps below unless `$ARGUMENTS` contains `y`.

## Instructions

You are deploying everything on staging to production (main).

### Step 1: Fetch latest

```bash
git fetch origin staging main
```

### Step 2: Verify staging has diverged from main

```bash
git log origin/main..origin/staging --oneline
```

If this is empty, there's nothing to deploy. Tell the user and stop.

### Step 2b: Validate staging compiles

Before deploying, verify the staging branch passes TypeScript:

```bash
git checkout origin/staging
pnpm typecheck
```

If typecheck fails, **stop and report the error**. Do NOT deploy broken code to production. Tell the user: "⚠️ Staging has TypeScript errors that must be fixed before deploying to main." Include the full error output.

### Step 3: Create PR from staging to main

```bash
gh pr list --base main --head staging --state open --json number --jq '.[0].number'
```

If an open PR already exists, use it. Otherwise create one:

```bash
gh pr create --base main --head staging --title "Deploy: $(git log origin/main..origin/staging --oneline | head -1 | cut -d' ' -f2-)" --body "$(cat <<'EOF'
## Summary
Deploying staging to production.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
EOF
)"
```

### Step 4: Merge

```bash
gh pr merge <PR_NUMBER> --merge
```

Do NOT use `--admin` — let CI checks run. If merge fails, stop and report.

### Step 5: Apply migrations to production

Always run the migration script — it's idempotent and skips already-applied migrations:

```bash
./scripts/apply-migrations.sh prod
```

If it fails, report the error **prominently** — this is production. Tell the user:

- The code is deployed but the database schema may be out of sync
- They should fix and re-run `./scripts/apply-migrations.sh prod`
- Backup files are in `supabase/backups/` if rollback is needed

### Step 6: Report

Tell the user:

- ✅ Deployed to production
- PR number and link
- Whether migrations were applied to production
- Summary of commits deployed (from the `git log` in Step 2)
