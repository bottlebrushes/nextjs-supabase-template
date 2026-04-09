#!/bin/bash

echo "🔍 Running pre-deployment checks..."
echo "=================================="

# Exit on any error
set -e

# 1. Type checking
echo "1️⃣  Running TypeScript type check..."
pnpm typecheck || { echo "❌ TypeScript errors found"; exit 1; }
echo "✅ TypeScript check passed"
echo ""

# 2. Linting
echo "2️⃣  Running ESLint..."
pnpm lint || { echo "❌ Linting errors found"; exit 1; }
echo "✅ Linting passed"
echo ""

# 3. Build test
echo "3️⃣  Testing production build..."
pnpm build || { echo "❌ Build failed"; exit 1; }
echo "✅ Build successful"
echo ""

# 4. Check for console.logs in source files
echo "4️⃣  Checking for console.log statements..."
CONSOLE_LOGS=$(grep -r "console\.log" --include="*.ts" --include="*.tsx" --exclude-dir=node_modules --exclude-dir=.next src/ app/ components/ lib/ 2>/dev/null || true)
if [ ! -z "$CONSOLE_LOGS" ]; then
    echo "⚠️  Warning: console.log statements found:"
    echo "$CONSOLE_LOGS" | head -10
    echo ""
fi

# 5. Check for TODO comments
echo "5️⃣  Checking for TODO comments..."
TODOS=$(grep -r "TODO\|FIXME\|XXX" --include="*.ts" --include="*.tsx" --exclude-dir=node_modules --exclude-dir=.next src/ app/ components/ lib/ 2>/dev/null || true)
if [ ! -z "$TODOS" ]; then
    echo "⚠️  Warning: TODO/FIXME comments found:"
    echo "$TODOS" | head -10
    echo ""
fi

# 6. Check bundle size
echo "6️⃣  Analyzing bundle size..."
if [ -d ".next" ]; then
    BUNDLE_SIZE=$(du -sh .next | cut -f1)
    echo "📦 Bundle size: $BUNDLE_SIZE"
    echo ""
fi

echo "=================================="
echo "✅ All critical checks passed!"
echo "⚠️  Please review any warnings above before deploying"
echo ""
echo "Ready to deploy? Run: pnpm start"