#!/bin/sh
# Vercel: 0 skips, 1 builds. Compare the entire push to the last successful deployment.
previous=${VERCEL_GIT_PREVIOUS_SHA:-}
current=$(git rev-parse --verify HEAD) || exit 1

# First deployment, redeploy, invalid ref, rewritten history or shallow checkout.
case "$previous" in
  ''|*[!0-9a-f]*|"$current") exit 1 ;;
esac
[ "${#previous}" -eq 40 ] || exit 1
git merge-base --is-ancestor "$previous" "$current" || exit 1

# Require a nonempty diff. Treat renames as deletion plus addition so both paths count.
git diff --quiet --no-renames "$previous" "$current" --
[ "$?" -eq 1 ] || exit 1

# Only root Markdown and documentation formats under docs/ are safe to skip.
git diff --quiet --no-renames "$previous" "$current" -- . \
  ':(top,exclude,glob)*.md' \
  ':(top,exclude,glob)docs/**/*.md' \
  ':(top,exclude,glob)docs/**/*.rst' \
  ':(top,exclude,glob)docs/**/*.pdf' \
  ':(top,exclude,glob)docs/**/*.mmd' || exit 1

echo "Only documentation changed since $previous, skipping build."
exit 0
