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
LC_ALL=C.UTF-8 expect fail "an emoji in the title" "docs: add a page 🚀" "$code"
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

# Colors are not risky, although the name says token. A change cannot add such an exception for itself.
git checkout -qb excused main
mkdir -p packages/ui/src
echo x >packages/ui/src/tokens.css
git add -A
git commit -qm "style: change a color"
expect pass "a path that main excuses" "style: change a color" "Reviewed: code, $(git rev-parse --short=7 HEAD), no blocking findings"
echo x >packages/ui/src/token.ts
echo '!packages/ui/src/token.ts' >>scripts/risky.txt
git add -A
git commit -qm "style: excuse a file"
code="Reviewed: code, $(git rev-parse --short=7 HEAD), no blocking findings"
expect fail "a path that excuses itself" "style: excuse a file" "$code"

# After the security review only tests may follow.
git checkout -qb later main
mkdir -p apps/server/src
echo x >apps/server/src/a.ts
echo x >apps/server/src/old.test.ts
git add -A
git commit -qm "feat: add a file"
security="Reviewed: security, $(git rev-parse --short=7 HEAD), no blocking findings"
echo x >apps/server/src/a.test.ts
git add -A
git commit -qm "test: add a test"
expect pass "a test after the security review" "feat: add a file" "Reviewed: code, $(git rev-parse --short=7 HEAD), no blocking findings"$'\n'"$security"
expect fail "a code review before the last test" "feat: add a file" "${security/security/code}"$'\n'"$security"
expect fail "a security review of main" "feat: add a file" "Reviewed: code, $(git rev-parse --short=7 HEAD), no blocking findings"$'\n'"Reviewed: security, $(git rev-parse --short=7 main), no blocking findings"
git rm -q apps/server/src/old.test.ts
git commit -qm "test: remove a test"
expect fail "a test removed after the security review" "feat: add a file" "Reviewed: code, $(git rev-parse --short=7 HEAD), no blocking findings"$'\n'"$security"
git reset -q --hard HEAD~1
echo y >apps/server/src/old.test.ts
git commit -qam "test: change a server test"
expect fail "a changed server test after the security review" "feat: add a file" "Reviewed: code, $(git rev-parse --short=7 HEAD), no blocking findings"$'\n'"$security"
git reset -q --hard HEAD~1
echo y >apps/server/src/a.ts
git commit -qam "fix: change the file"
expect fail "code after the security review" "feat: add a file" "Reviewed: code, $(git rev-parse --short=7 HEAD), no blocking findings"$'\n'"$security"

# Main fixes a file, and the branch merges main but keeps its own old file.
git checkout -q main
git checkout -qb fixed
mkdir -p apps/server/src
echo old >apps/server/src/b.ts
git add -A
git commit -qm "feat: add b"
start="$(git rev-parse HEAD)"
git checkout -q main && git merge -q --ff-only fixed
git checkout -qb undoes "$start"
echo x >apps/server/src/c.ts
git add -A
git commit -qm "feat: add c"
security="Reviewed: security, $(git rev-parse --short=7 HEAD), no blocking findings"
git checkout -q main
echo safe >apps/server/src/b.ts
git commit -qam "fix: close a hole"
git checkout -q undoes
git merge -q -s ours -m "chore: merge main" main
expect fail "a merge that undoes a fix from main" "feat: add c" "Reviewed: code, $(git rev-parse --short=7 HEAD), no blocking findings"$'\n'"$security"

git checkout -qb odd main
echo x >"$(printf 'apps/server/src/z\377.ts')"
git add -A
git commit -qm "feat: add an odd name"
LC_ALL=C.UTF-8 expect fail "a risky file whose name is not text" "feat: add an odd name" "Reviewed: code, $(git rev-parse --short=7 HEAD), no blocking findings"

git checkout -qb broken main
printf '^a(\n' >>scripts/risky.txt
git add -A
git commit -qm "chore: break the list"
code="Reviewed: code, $(git rev-parse --short=7 HEAD), no blocking findings"
expect fail "a list that grep cannot read" "chore: break the list" "$code"$'\n'"${code/code,/security,}"

[[ "$failures" -eq 0 ]] || exit 1
echo "check-review.test: passed"
