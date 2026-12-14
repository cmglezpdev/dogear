#!/bin/sh
# Vercel's Ignored Build Step, run from site/. It deploys only when site/ changed.
# Exit 0 skips the deployment and exit 1 builds it. Vercel fails the deployment
# on any other code, so every git error below becomes a build.

# Compare with the last successful deployment of this branch. Vercel's clone has only
# the newest commits, so fetch that one when it is missing.
previous=$VERCEL_GIT_PREVIOUS_SHA

if [ -n "$previous" ] && {
  git cat-file -e "$previous^{commit}" 2>/dev/null ||
    git fetch --quiet --depth=1 origin "$previous" 2>/dev/null
}; then
  git diff --quiet "$previous" HEAD -- . && exit 0
  exit 1
fi

# Production has nothing else to compare with.
[ "$VERCEL_ENV" = production ] && exit 1

# A preview compares its whole branch with main.
git fetch --quiet --depth=100 origin main || exit 1
base=$(git merge-base FETCH_HEAD HEAD) || exit 1
git diff --quiet "$base" HEAD -- . && exit 0
exit 1
