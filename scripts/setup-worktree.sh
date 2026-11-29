#!/usr/bin/env bash
# Copy the git-ignored local files a new worktree needs from the main checkout.
# Git does not carry ignored files into a worktree, so T3 runs this when it creates one.
#   bash scripts/setup-worktree.sh
# Existing files are never overwritten. Running it in the main checkout does nothing.
set -euo pipefail

# Paths relative to the repository root. Add new ignored files here (for example .env).
FILES=(
  ".claude/settings.json"
)

target="$(git rev-parse --show-toplevel)"
source="$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")"

if [ "$target" = "$source" ]; then
  echo "setup-worktree: this is the main checkout, nothing to copy."
  exit 0
fi

for file in "${FILES[@]}"; do
  if [ ! -f "$source/$file" ]; then
    echo "setup-worktree: skipped $file (not in $source)"
    continue
  fi

  if [ -e "$target/$file" ]; then
    echo "setup-worktree: kept existing $file"
    continue
  fi

  mkdir -p "$(dirname "$target/$file")"
  cp -p "$source/$file" "$target/$file"
  echo "setup-worktree: copied $file"
done
