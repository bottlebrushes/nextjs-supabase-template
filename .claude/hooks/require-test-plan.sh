#!/usr/bin/env bash
# Hook 1: Require test plan before PR creation
# Blocks `gh pr create` if test-plans/<branch>.md is missing or too short

set -euo pipefail

BRANCH=$(git rev-parse --abbrev-ref HEAD)
PLAN="test-plans/${BRANCH}.md"

if [ ! -f "$PLAN" ]; then
  echo "BLOCKED: Test plan not found at ${PLAN}." >&2
  echo "Write a test plan to ${PLAN} before creating a PR. See CLAUDE.md for the required format (Summary, Prerequisites, Test Scenarios, Regression Areas)." >&2
  exit 2
fi

LINE_COUNT=$(wc -l < "$PLAN")
if [ "$LINE_COUNT" -lt 10 ]; then
  echo "BLOCKED: Test plan at ${PLAN} is too short (${LINE_COUNT} lines, need >10)." >&2
  echo "The test plan must include Summary, Prerequisites, Test Scenarios, and Regression Areas." >&2
  exit 2
fi

exit 0
