#!/bin/sh
# Exit 0 skips the deployment and exit 1 builds it. Vercel fails the deployment
# on any other code, so every git error below becomes a build.

[ "$VERCEL_ENV" = production ] && exit 1

# After a force-push the last deployed commit can be gone, so fall back to main.
if [ -n "$VERCEL_GIT_PREVIOUS_SHA" ] && git cat-file -e "$VERCEL_GIT_PREVIOUS_SHA^{commit}" 2>/dev/null; then
  git diff --quiet "$VERCEL_GIT_PREVIOUS_SHA" HEAD -- . && exit 0
  exit 1
fi

git fetch --quiet --depth=100 origin main || exit 1
base=$(git merge-base FETCH_HEAD HEAD) || exit 1
git diff --quiet "$base" HEAD -- . && exit 0
exit 1
