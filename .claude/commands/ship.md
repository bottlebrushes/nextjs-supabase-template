Ship a feature to production: feature → dev → staging → main.

## REQUIRED: Confirmation check

**This skill requires explicit confirmation to run.** The user must invoke it as `/ship y` or `/ship y <branch>`.

Check the `$ARGUMENTS` variable. If the first word is not `y` (case-insensitive), **refuse to run** and respond with:

> ⛔ Production deployment requires confirmation. Run `/ship y` (or `/ship y <branch>`) to proceed.

Do NOT proceed with any of the steps below unless `$ARGUMENTS` starts with `y`.

## Flags

Parse `$ARGUMENTS` for these flags (order-independent, after the leading `y`):

- **`yolo`** — skip the test plan pipeline (Steps 3a–3c). Use when shipping trivial or time-sensitive changes.

Everything else in `$ARGUMENTS` (after `y` and any flags) is the branch name.

Examples:

- `/ship y` — ship current branch with full testing
- `/ship y my-feature` — ship `my-feature` with full testing
- `/ship y yolo` — ship current branch, skip testing
- `/ship y yolo my-feature` — ship `my-feature`, skip testing

## Instructions

You are shipping a feature branch all the way to production. This runs the full three-tier flow: land on dev → promote to staging → deploy to main.

### Step 1: Determine the branch

Parse `$ARGUMENTS` — strip the leading `y` and any flags (`yolo`), use the remainder as the branch name. If no branch is specified, use the current branch.

If the branch is `dev`, `staging`, or `main`, stop and ask the user which feature branch to ship.

### Step 2: Pre-flight checks

**2a. Verify clean working tree:**

```bash
git status --short
```

If there are uncommitted changes, stop and ask the user whether to commit them first.

**2b. Verify the branch is pushed to remote:**

```bash
git ls-remote --heads origin "$BRANCH"
```

If the branch doesn't exist on the remote, push it:

```bash
git push -u origin "$BRANCH"
```

### Step 3: Test plan pipeline

**If `yolo` flag is set, skip this entire step and go to Step 4.**

This step ensures the three test plan artifacts exist and are valid before creating any PRs. All three are required by PreToolUse hooks on `gh pr create`.

**IMPORTANT: Identify changes correctly.** Use merge-base to see ONLY what this branch changed — not what other branches added to dev since this branch was created:

```bash
MERGE_BASE=$(git merge-base origin/dev "$BRANCH")
git log "$MERGE_BASE".."$BRANCH" --oneline   # commits unique to this branch
git diff "$MERGE_BASE".."$BRANCH" --stat      # files this branch actually changed
```

Do NOT use `git diff dev..$BRANCH` or `git diff origin/dev..$BRANCH` — those include changes from other merged branches and will produce an incorrect test plan.

**3a. Write test plan → `test-plans/$BRANCH.md`**

Check if the test plan file already exists:

```bash
test -f test-plans/$BRANCH.md && wc -l test-plans/$BRANCH.md
```

If missing or under 10 lines, write an exhaustive test plan **covering only the changes from this branch** (use the merge-base diff above). The test plan must contain:

- **Summary**: What changed and why
- **Prerequisites**: Env setup, test data, login steps
- **Test scenarios**: Step-by-step manual tests covering happy paths and edge cases, with expected results
- **Regression areas**: Existing functionality that could break

Commit the test plan.

**3b. Execute tests → `test-plans/$BRANCH-results.md`**

Check if results already exist:

```bash
test -f test-plans/$BRANCH-results.md && echo "exists"
```

If missing, spawn a subagent to run the `/test` skill against the test plan. The subagent should:

1. Execute all test scenarios from the test plan
2. Fix any bugs encountered during testing
3. Write results to `test-plans/$BRANCH-results.md`

The results file must contain: dates, at least 5 concrete test steps with pass/fail, specific UI elements/pages referenced, and an overall PASS verdict.

Commit the results.

**3c. Review tests → `test-plans/$BRANCH-review.md`**

Check if review already exists:

```bash
test -f test-plans/$BRANCH-review.md && echo "exists"
```

If missing, spawn a review subagent to analyze the test results. The review must contain:

- **Skipped/blocked analysis**: Which tests were skipped and why, or explicit confirmation that none were skipped
- **Coverage gaps**: Untested paths or edge cases, or confirmation that coverage is adequate
- **Execution quality**: Any hiccups, flaky steps, retries, or infrastructure issues
- **Verdict**: Explicit `APPROVED` or `NEEDS_WORK` with rationale

If verdict is `NEEDS_WORK`, fix issues and re-run 3b–3c.

Commit the review.

### Step 4: Land on dev

Check if already merged to dev:

```bash
gh pr list --base dev --head "$BRANCH" --state merged --json number,mergeCommit --jq '.[0]'
```

If already merged, note the PR number and merge commit and skip to Step 5.

If not merged, check for an open PR:

```bash
gh pr list --base dev --head "$BRANCH" --state open --json number --jq '.[0].number'
```

If an open PR exists, use it. Otherwise create one. Include a condensed test plan summary in the PR body:

```bash
gh pr create --base dev --head "$BRANCH" --title "$BRANCH" --body "$(cat <<'EOF'
## Test Plan
<condensed summary of test-plans/$BRANCH.md — key scenarios and results>

🤖 Generated with [Claude Code](https://claude.com/claude-code)
EOF
)"
```

Merge the dev PR:

```bash
gh pr merge <DEV_PR_NUMBER> --merge --admin
```

Get the merge commit:

```bash
MERGE_COMMIT=$(gh pr list --base dev --head "$BRANCH" --state merged --json mergeCommit --jq '.[0].mergeCommit.oid')
DEV_PR=$(gh pr list --base dev --head "$BRANCH" --state merged --json number --jq '.[0].number')
```

### Step 4b: Apply migrations to dev

Always run the migration script — it's idempotent and skips already-applied migrations:

```bash
./scripts/apply-migrations.sh dev
```

If it fails, stop and report the error. Do not continue to Step 5.

### Step 5: Promote to staging (cherry-pick)

```bash
git fetch origin staging
git checkout -b release/$BRANCH origin/staging
git cherry-pick -m 1 $MERGE_COMMIT
```

If the cherry-pick has conflicts, stop and report them to the user. Do not force-resolve.

Push and create PR to staging:

```bash
git push -u origin release/$BRANCH
gh pr create --base staging --head release/$BRANCH --title "Promote: $BRANCH" --body "$(cat <<'EOF'
Cherry-pick of dev PR #$DEV_PR ($BRANCH) for production promotion.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
EOF
)"
```

Merge the staging PR:

```bash
gh pr merge <STAGING_PR_NUMBER> --merge
```

Do NOT use `--admin` — let CI checks run. If merge fails, stop and report.

### Step 5b: Apply migrations to staging

Always run the migration script — it's idempotent and skips already-applied migrations:

```bash
./scripts/apply-migrations.sh staging
```

If it fails, stop and report the error. Do not continue to Step 5c.

### Step 5c: Validate staging compiles

After merging to staging, verify the staging branch passes TypeScript before deploying to main:

```bash
git fetch origin staging
git checkout origin/staging
pnpm typecheck
```

If typecheck fails, **stop and report the error to the user**. Do NOT proceed to deploy to main.

Tell the user: "⚠️ Staging has TypeScript errors that must be fixed before deploying to main." Include the full error output.

### Step 6: Deploy to production (staging → main)

```bash
git fetch origin staging main
```

Check staging has diverged from main:

```bash
git log origin/main..origin/staging --oneline
```

If empty after the promote step, something went wrong — stop and report.

Create and merge the production PR:

```bash
gh pr create --base main --head staging --title "Deploy: $BRANCH" --body "$(cat <<'EOF'
## Summary
Shipping $BRANCH to production (dev PR #$DEV_PR).

🤖 Generated with [Claude Code](https://claude.com/claude-code)
EOF
)"
```

If a PR from staging → main already exists, use it instead.

```bash
gh pr merge <PROD_PR_NUMBER> --merge
```

Do NOT use `--admin` — let CI checks run. If merge fails, stop and report.

### Step 6b: Apply migrations to production

Always run the migration script — it's idempotent and skips already-applied migrations:

```bash
./scripts/apply-migrations.sh prod
```

If it fails, report the error **prominently**. Tell the user the code is deployed but the database schema may be out of sync, and they should fix and re-run `./scripts/apply-migrations.sh prod`.

### Step 7: Cleanup

```bash
git checkout dev
git branch -D release/$BRANCH
git push origin --delete release/$BRANCH
```

### Step 8: Report

Tell the user:

- ✅ Shipped `$BRANCH` to production
- Whether testing was run or skipped (`yolo`)
- Dev PR number, staging PR number, and production PR number with links
- Which environments had migrations applied (dev, staging, prod)
- Summary of what was deployed
- Any warnings encountered
