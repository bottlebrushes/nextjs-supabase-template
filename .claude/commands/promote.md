Promote a feature from dev to staging for production readiness.

## Instructions

You are promoting a single feature branch's changes from `dev` to `staging` via cherry-pick. This ensures only the intended feature reaches staging, not all of dev's WIP.

### Step 1: Determine the branch to promote

Check if the user specified a branch name in `$ARGUMENTS`. If not, use the current branch.

```bash
BRANCH=${ARGUMENTS:-$(git rev-parse --abbrev-ref HEAD)}
```

If the branch is `dev`, `staging`, or `main`, stop and ask the user which feature branch to promote.

### Step 2: Pre-flight checks

**2a. Verify clean working tree:**

```bash
git status --short
```

If there are uncommitted changes, stop and ask the user whether to commit them first.

**2b. Verify the branch has been merged to dev:**

```bash
gh pr list --base dev --head "$BRANCH" --state merged --json number,mergeCommit --jq '.[0]'
```

If no merged PR is found, stop and tell the user: "Branch `$BRANCH` hasn't been merged to dev yet. Create a PR to dev first, test it there, then promote."

### Step 3: Get the merge commit

```bash
MERGE_COMMIT=$(gh pr list --base dev --head "$BRANCH" --state merged --json mergeCommit --jq '.[0].mergeCommit.oid')
PR_NUMBER=$(gh pr list --base dev --head "$BRANCH" --state merged --json number --jq '.[0].number')
```

### Step 4: Cherry-pick onto a release branch

```bash
git fetch origin staging
git checkout -b release/$BRANCH origin/staging
git cherry-pick -m 1 $MERGE_COMMIT
```

If the cherry-pick has conflicts, stop and report them to the user. Do not force-resolve.

### Step 5: Push and create PR to staging

```bash
git push -u origin release/$BRANCH
gh pr create --base staging --head release/$BRANCH --title "Promote: $BRANCH" --body "$(cat <<EOF
## Summary
Cherry-pick of dev PR #$PR_NUMBER ($BRANCH) for production promotion.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
EOF
)"
```

### Step 6: Merge PR to staging

```bash
gh pr merge <PR_NUMBER> --merge
```

Do NOT use `--admin` — let CI checks run.

If merge fails, stop and report to the user.

### Step 6b: Apply migrations to staging

Always run the migration script — it's idempotent and skips already-applied migrations:

```bash
./scripts/apply-migrations.sh staging
```

If it fails, report the error but do NOT roll back. Tell the user the code is merged to staging but migrations need manual attention (`./scripts/apply-migrations.sh staging`).

### Step 6c: Validate staging compiles

After merging to staging, verify the staging branch passes TypeScript:

```bash
git fetch origin staging
git checkout origin/staging
pnpm typecheck
```

If typecheck fails, **stop and warn the user** — the promotion introduced or carried a TypeScript error that must be fixed before deploying to main.

### Step 7: Cleanup

```bash
git checkout dev
git branch -D release/$BRANCH
git push origin --delete release/$BRANCH
```

### Step 8: Report

Tell the user:

- ✅ Promoted `$BRANCH` to staging
- PR numbers for both the original dev PR and the staging PR
- Whether migrations were applied to staging
- Ready to ship with `/ship y` when desired
