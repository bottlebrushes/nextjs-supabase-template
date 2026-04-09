Create a PR from the current branch to dev and merge it: $ARGUMENTS

## Instructions

You are landing a feature branch onto `dev` by creating and merging a pull request.

### Step 1: Determine the branch

Use `$ARGUMENTS` as the branch name if provided, otherwise use the current branch.

If the branch is `dev`, `staging`, or `main`, stop and ask the user which feature branch to land.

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

### Step 3: Check for existing PR

```bash
gh pr list --base dev --head "$BRANCH" --state merged --json number --jq '.[0].number'
```

If a merged PR is found, report "Branch `$BRANCH` is already merged to dev (PR #N)" and stop.

```bash
gh pr list --base dev --head "$BRANCH" --state open --json number,url --jq '.[0]'
```

If an open PR exists, use it instead of creating a new one.

### Step 4: Create PR to dev

**IMPORTANT: Identify changes correctly.** Use merge-base to see ONLY what this branch changed — not what other branches added to dev since this branch was created:

```bash
MERGE_BASE=$(git merge-base origin/dev "$BRANCH")
git log "$MERGE_BASE".."$BRANCH" --oneline   # commits unique to this branch
git diff "$MERGE_BASE".."$BRANCH" --stat      # files this branch actually changed
```

Do NOT use `git diff dev..$BRANCH` or `git diff origin/dev..$BRANCH` — those include changes from other merged branches.

If no existing PR, create one. Base the title and description ONLY on the merge-base diff above:

```bash
gh pr create --base dev --head "$BRANCH" --title "$BRANCH" --body "$(cat <<'EOF'
🤖 Generated with [Claude Code](https://claude.com/claude-code)
EOF
)"
```

### Step 5: Merge

```bash
gh pr merge <PR_NUMBER> --merge --admin
```

### Step 6: Apply migrations to dev

Always run the migration script — it's idempotent and skips already-applied migrations:

```bash
./scripts/apply-migrations.sh dev
```

If it fails, report the error but do NOT roll back the merge. Tell the user the code is merged but migrations need manual attention (`./scripts/apply-migrations.sh dev`).

### Step 7: Report

Tell the user:

- ✅ Landed `$BRANCH` on dev
- PR number and link
- Whether migrations were applied (and to which env)
