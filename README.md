# Next.js + Supabase Project Template

A production-ready project template with CI/CD, Claude Code hooks, automated test enforcement, database migration tooling, and a full dev→staging→main deployment pipeline.

## What's Included

### Git Hooks (Husky)
- **pre-commit**: lint-staged + TypeScript type checking
- **pre-push**: blocks direct pushes to main, warns about stale branches, runs full pre-deploy checks

### GitHub Actions
- **enforce-branch-flow**: PRs to main must come from staging; PRs to staging must come from dev or release/*
- **sync-main-to-dev**: auto-merges main back to dev after every deploy to prevent drift

### Claude Code Hooks
- Migration filename validation (14-digit timestamps)
- Vercel env var corruption prevention (printf vs echo)
- Test plan enforcement (3-artifact pipeline before PR creation)
- Auto-commit WIP on session end
- Schema docs update reminders after migrations

### Claude Code Commands
- `/pr` — land feature branch on dev
- `/promote` — cherry-pick from dev to staging
- `/deploy y` — deploy staging to main
- `/ship y` — full pipeline (dev → staging → main)
- `/test` — automated QA with Gemini-powered browser testing
- `/browse` — Playwright browser automation

### Scripts
- `browser.js` — Playwright browser automation with session persistence
- `qa-agent/` — Gemini-powered test execution framework
- `pre-deploy.sh` — typecheck + lint + build + console.log/TODO scan
- `git-cleanup.sh` — prune merged/stale branches
- `backup-db.sh` — pre-migration database backup
- `apply-migrations.sh` — idempotent migration runner (dev/staging/prod)
- `query-db.sh` — interactive database query helper

### Test Plan Pipeline
Three artifacts required before any PR:
1. `test-plans/<branch>.md` — exhaustive test plan (≥10 lines)
2. `test-plans/<branch>-results.md` — genuine test execution results
3. `test-plans/<branch>-review.md` — review with APPROVED/NEEDS_WORK verdict

## Quick Start

### 1. Create from template

Click **"Use this template"** on GitHub, or:

```bash
gh repo create my-project --template bottlebrushes/nextjs-supabase-template --public
git clone https://github.com/YOUR_USER/my-project
cd my-project
```

### 2. Run bootstrap

```bash
./bootstrap.sh
```

This will:
- Prompt for project name, admin email, Supabase project refs
- Replace all placeholder tokens
- Install dependencies (pnpm + scripts)
- Set up Husky git hooks
- Install Playwright chromium
- Create main/staging/dev branches

### 3. Configure

1. Edit `.env.local` with your Supabase credentials
2. Edit `scripts/supabase-envs.sh` with your project refs (if not set during bootstrap)
3. Push all branches: `git push -u origin main staging dev`
4. Set `dev` as default branch on GitHub

## Branching Strategy

```
feature branches → dev → staging → main
```

- **dev**: default branch for all feature work
- **staging**: release candidate (production-ready only)
- **main**: production

## Checking for Template Updates

Add the template as a remote:

```bash
git remote add template https://github.com/bottlebrushes/nextjs-supabase-template.git
```

Diff against latest template:

```bash
git fetch template
git diff HEAD template/main -- .claude/ .husky/ .github/ scripts/pre-deploy.sh scripts/git-cleanup.sh
```

## Tech Stack

- Next.js 15+ / React 19+
- Supabase (auth, database, storage)
- Tailwind CSS + shadcn/ui
- TypeScript (strict mode)
- pnpm
- Vercel deployment
- Playwright (browser automation)
- Vitest (unit testing)

## Requirements

- Node.js 18+
- pnpm
- PostgreSQL client (`brew install libpq`) for migration scripts
- GitHub CLI (`gh`) for PR workflows
