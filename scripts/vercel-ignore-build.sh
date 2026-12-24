#!/bin/sh
# Vercel "Ignored Build Step": exit 0 skips the build, exit 1 builds.
# Skips only when everything since this branch's last successful deployment is
# documentation or tooling output. Every unclear case builds.

previous="$VERCEL_GIT_PREVIOUS_SHA"
current="$(git rev-parse HEAD)" || exit 1

# First deployment of a branch, or a manual redeploy (e.g. after an env change).
if [ -z "$previous" ] || [ "$previous" = "$current" ]; then
  exit 1
fi

# Fails, and therefore builds, if $previous is outside Vercel's shallow clone.
git diff --quiet "$previous" "$current" -- . \
  ':(exclude)docs' \
  ':(exclude)outputs' \
  ':(exclude)output' \
  ':(exclude)tmp' \
  ':(exclude).claude' \
  ':(exclude).cursor' \
  ':(exclude).idea' \
  ':(exclude,glob)*.md' || exit 1

echo "Only documentation changed since $previous, skipping build."
exit 0
