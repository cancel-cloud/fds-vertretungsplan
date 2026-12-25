#!/bin/sh
# Exercise the ignore command in a disposable clone, without changing the checkout.
set -eu
scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT
script="$(pwd)/scripts/vercel-ignore-build.sh"
git clone -q --no-local --depth 1 --single-branch . "$scratch/repo"
cd "$scratch/repo"
git config user.name "Build test"
git config user.email "test@example.invalid"

commit() {
  git add -A
  git -c commit.gpgSign=false commit -qm fixture --allow-empty
}

check() {
  actual=0
  VERCEL_GIT_PREVIOUS_SHA="$2" sh "$script" >/dev/null 2>&1 || actual=$?
  if [ "$actual" != "$1" ]; then
    echo "$3: expected $1, got $actual" >&2
    failed=1
  fi
  count=$((count + 1))
}

failed=0
count=0
base=$(git rev-parse HEAD)
echo note >> README.md
mkdir -p docs/nested
echo note > docs/nested/guide.md
commit
check 0 "$base" docs
check 1 '' first-deployment
check 1 "$(git rev-parse HEAD)" redeploy
check 1 1111111111111111111111111111111111111111 missing-object
check 1 HEAD~1 invalid-sha
before=$(git rev-parse HEAD)
commit
check 1 "$before" empty-diff

# Both Markdown files are runtime inputs in this fixture.
before=$(git rev-parse HEAD)
echo 'export { default } from "./guide.md";' > src/guide.ts
echo 'fetch("/guide.md");' >> src/guide.ts
echo note > src/guide.md
echo note > public/guide.md
commit
check 1 "$before" runtime-files
before=$(git rev-parse HEAD)
echo code >> src/guide.ts
commit
check 1 "$before" code
echo note >> README.md
commit
check 1 "$before" earlier-code-in-push
before=$(git rev-parse HEAD)
echo note >> README.md
echo code >> src/guide.ts
commit
check 1 "$before" mixed

for file in src/guide.md public/guide.md package.json package-lock.json next.config.ts vercel.json scripts/vercel-ignore-build.sh docs/config.js; do
  before=$(git rev-parse HEAD)
  echo change >> "$file"
  commit
  check 1 "$before" "$file"
done
before=$(git rev-parse HEAD)
git mv public/guide.md docs/moved.md
commit
check 1 "$before" rename-into-docs
before=$(git rev-parse HEAD)
git mv docs/moved.md public/new.md
commit
check 1 "$before" rename-out-of-docs
before=$(git rev-parse HEAD)
git rm -q public/new.md
commit
check 1 "$before" delete-runtime
before=$(git rev-parse HEAD)
git rm -q docs/nested/guide.md
commit
check 0 "$before" delete-docs
echo "$count build decisions tested"
exit "$failed"
