#!/usr/bin/env bash
# Tests scripts/check-review.sh in a throwaway repository.
set -euo pipefail
source_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
root="$(mktemp -d)"
trap 'rm -rf "$root"' EXIT
cd "$root"
git init -q -b main
git config user.name test
git config user.email test@users.noreply.github.com
git config core.hooksPath /dev/null
mkdir -p scripts .github/verasic-governance/hooks docs
cp "$source_root"/scripts/{check-review.sh,check_private.py,risky.txt} scripts/
cp "$source_root/.github/verasic-governance/hooks/commit-msg" .github/verasic-governance/hooks/
git add -A
git commit -qm "chore: start"

failures=0
# expect pass|fail NAME TITLE BODY
expect() {
  local want="$1" name="$2" got=pass
  PR_TITLE="$3" PR_BODY="$4"$'\n'"${issue-Closes #1}" bash scripts/check-review.sh main >/dev/null 2>&1 || got=fail
  [[ "$got" == "$want" ]] || { echo "FAIL: $name: expected $want, got $got" >&2; failures=1; }
}

git checkout -qb safe
echo text >docs/page.md
git add -A
old="$(git rev-parse HEAD)"
git commit -qm "docs: add a page"
new="$(git rev-parse --short=7 HEAD)"
code="Reviewed: code, $new, no blocking findings"
expect pass "a reviewed safe change" "docs: add a page" "$code"
expect pass "windows line ends" "docs: add a page" "Text"$'\r\n'"$code"$'\r\n'
expect fail "no review" "docs: add a page" "Looks good"
expect fail "empty body" "docs: add a page" ""
expect fail "a review of an older commit" "docs: add a page" "Reviewed: code, ${old:0:7}, no blocking findings"
expect fail "a review without a result" "docs: add a page" "Reviewed: code, $new"
expect fail "a review inside a comment" "docs: add a page" "<!-- "$'\n'"$code"$'\n'" -->"
expect fail "a review inside an unclosed comment" "docs: add a page" "<!-- "$'\n'"$code"
expect fail "a review with open findings" "docs: add a page" "Reviewed: code, $new, two blocking findings, not fixed"
issue="" expect fail "no issue" "docs: add a page" "$code"
issue="No issue: <reason>" expect fail "a reason left as it was" "docs: add a page" "$code"
issue="No issue: typo" expect pass "a reason for no issue" "docs: add a page" "$code"
expect fail "a review with an exception" "docs: add a page" "$code except one"
expect pass "a review with a note" "docs: add a page" "$code, two small ones fixed"
expect fail "an email address in the title" "docs: add budi@""gmail.com" "$code"
expect fail "a title that only git may use" "fixup! Whatever" "$code"
expect fail "a title that looks like a comment" "# Whatever." "$code"
expect fail "a bad title" "Add a page" "$code"
expect fail "an empty title" "" "$code"

# A move out of a risky folder must still count as risky.
git checkout -qb risky main
mkdir -p docs
git mv scripts/risky.txt docs/moved.txt
printf '^zzz$\n' >scripts/risky.txt
git add -A
git commit -qm "chore: move the list"
new="$(git rev-parse --short=7 HEAD)"
code="Reviewed: code, $new, no blocking findings"
expect fail "a risky change with one review" "chore: move the list" "$code"
expect pass "a risky change with two reviews" "chore: move the list" "$code"$'\n'"Reviewed: security, $new, no blocking findings"

git checkout -qb quoted main
mkdir -p .github
echo x >'.github/a"b.yml'
git add -A
git commit -qm "ci: add a file with an odd name"
code="Reviewed: code, $(git rev-parse --short=7 HEAD), no blocking findings"
expect fail "a risky file with a quote in its name" "ci: add a file" "$code"

git checkout -qb broken main
printf '^a(\n' >>scripts/risky.txt
git add -A
git commit -qm "chore: break the list"
code="Reviewed: code, $(git rev-parse --short=7 HEAD), no blocking findings"
expect fail "a list that grep cannot read" "chore: break the list" "$code"$'\n'"${code/code,/security,}"

[[ "$failures" -eq 0 ]] || exit 1
echo "check-review.test: passed"
