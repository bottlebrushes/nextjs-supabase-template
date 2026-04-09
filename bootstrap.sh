#!/bin/bash
# Bootstrap script for nextjs-supabase-template
# Run this once after creating a project from the template.
# It replaces placeholder tokens with your project-specific values.

set -euo pipefail

echo "==================================="
echo "  Project Bootstrap"
echo "==================================="
echo ""

# Detect defaults
DEFAULT_NAME=$(basename "$(pwd)")
DEFAULT_REPO_PATH="$(pwd)"

# Collect values
read -p "Project name [$DEFAULT_NAME]: " PROJECT_NAME
PROJECT_NAME="${PROJECT_NAME:-$DEFAULT_NAME}"

read -p "Admin/test email: " ADMIN_EMAIL
if [[ -z "$ADMIN_EMAIL" ]]; then
  echo "ERROR: Admin email is required" >&2
  exit 1
fi

read -p "Repo path [$DEFAULT_REPO_PATH]: " REPO_PATH
REPO_PATH="${REPO_PATH:-$DEFAULT_REPO_PATH}"

read -p "Schema docs path [docs/db-schema.md]: " SCHEMA_DOCS_PATH
SCHEMA_DOCS_PATH="${SCHEMA_DOCS_PATH:-docs/db-schema.md}"

echo ""
echo "Supabase project refs (leave blank to configure later):"

read -p "  Dev project ref: " DEV_PROJECT_REF
DEV_PROJECT_REF="${DEV_PROJECT_REF:-__DEV_PROJECT_REF__}"

read -p "  Dev pooler host [aws-0-us-west-1.pooler.supabase.com]: " DEV_POOLER_HOST
DEV_POOLER_HOST="${DEV_POOLER_HOST:-aws-0-us-west-1.pooler.supabase.com}"

read -p "  Staging project ref: " STAGING_PROJECT_REF
STAGING_PROJECT_REF="${STAGING_PROJECT_REF:-__STAGING_PROJECT_REF__}"

read -p "  Staging pooler host [aws-0-us-west-1.pooler.supabase.com]: " STAGING_POOLER_HOST
STAGING_POOLER_HOST="${STAGING_POOLER_HOST:-aws-0-us-west-1.pooler.supabase.com}"

read -p "  Prod project ref: " PROD_PROJECT_REF
PROD_PROJECT_REF="${PROD_PROJECT_REF:-__PROD_PROJECT_REF__}"

read -p "  Prod pooler host [aws-0-us-west-1.pooler.supabase.com]: " PROD_POOLER_HOST
PROD_POOLER_HOST="${PROD_POOLER_HOST:-aws-0-us-west-1.pooler.supabase.com}"

echo ""
echo "Applying configuration..."

# Replace tokens in all files (excluding .git, node_modules, and binary files)
find . -type f \
  -not -path './.git/*' \
  -not -path '*/node_modules/*' \
  -not -name '*.png' -not -name '*.jpg' -not -name '*.ico' \
  -not -name 'bootstrap.sh' \
  | while read -r file; do
    if file "$file" | grep -q text; then
      sed -i '' \
        -e "s|__PROJECT_NAME__|${PROJECT_NAME}|g" \
        -e "s|__ADMIN_EMAIL__|${ADMIN_EMAIL}|g" \
        -e "s|__REPO_PATH__|${REPO_PATH}|g" \
        -e "s|__SCHEMA_DOCS_PATH__|${SCHEMA_DOCS_PATH}|g" \
        -e "s|__DEV_PROJECT_REF__|${DEV_PROJECT_REF}|g" \
        -e "s|__DEV_POOLER_HOST__|${DEV_POOLER_HOST}|g" \
        -e "s|__STAGING_PROJECT_REF__|${STAGING_PROJECT_REF}|g" \
        -e "s|__STAGING_POOLER_HOST__|${STAGING_POOLER_HOST}|g" \
        -e "s|__PROD_PROJECT_REF__|${PROD_PROJECT_REF}|g" \
        -e "s|__PROD_POOLER_HOST__|${PROD_POOLER_HOST}|g" \
        "$file" 2>/dev/null || true
    fi
  done

echo "Tokens replaced."

# Create schema docs directory
SCHEMA_DIR=$(dirname "$SCHEMA_DOCS_PATH")
mkdir -p "$SCHEMA_DIR"
if [[ ! -f "$SCHEMA_DOCS_PATH" ]]; then
  echo "# Database Schema" > "$SCHEMA_DOCS_PATH"
  echo "" >> "$SCHEMA_DOCS_PATH"
  echo "Document your database schema here." >> "$SCHEMA_DOCS_PATH"
fi

# Create .env.local from example
if [[ ! -f .env.local ]]; then
  cp .env.local.example .env.local
  echo "Created .env.local from .env.local.example — edit it with your Supabase credentials."
fi

# Install dependencies
echo ""
echo "Installing dependencies..."
pnpm install

echo "Installing scripts dependencies..."
cd scripts && npm install && cd ..

# Initialize Husky
echo "Setting up git hooks..."
npx husky

# Install Playwright chromium
echo "Installing Playwright chromium..."
npx playwright install chromium

# Set up branches
echo ""
echo "Setting up branches..."
CURRENT_BRANCH=$(git rev-parse --abbrev-ref HEAD 2>/dev/null || echo "")

if [[ "$CURRENT_BRANCH" == "main" ]] || [[ -z "$CURRENT_BRANCH" ]]; then
  # We're on main (or fresh repo), create the branch structure
  git add -A
  git commit -m "Initialize project from template" --allow-empty 2>/dev/null || true

  # Create staging and dev branches
  git branch staging 2>/dev/null || true
  git branch dev 2>/dev/null || true

  echo "Created branches: main, staging, dev"
  echo "Switching to dev..."
  git checkout dev
fi

# Update .template-version
TEMPLATE_SHA=$(git log --format='%H' -1 2>/dev/null || echo "unknown")
echo "$TEMPLATE_SHA" > .template-version

# Archive bootstrap script
mkdir -p .bootstrap-archive
mv bootstrap.sh .bootstrap-archive/bootstrap.sh
echo "Bootstrap script archived to .bootstrap-archive/"

echo ""
echo "==================================="
echo "  Setup complete!"
echo "==================================="
echo ""
echo "Next steps:"
echo "  1. Edit .env.local with your Supabase credentials"
if [[ "$DEV_PROJECT_REF" == "__DEV_PROJECT_REF__" ]]; then
  echo "  2. Edit scripts/supabase-envs.sh with your Supabase project refs"
fi
echo "  3. Push to remote: git push -u origin main staging dev"
echo "  4. Set dev as default branch on GitHub"
echo "  5. Start building: git checkout -b my-first-feature"
echo ""
