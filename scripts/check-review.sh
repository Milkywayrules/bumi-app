#!/usr/bin/env bash
# Checks a pull request's title, and that its description names an issue and the reviews of its last commit.
#   PR_TITLE="..." PR_BODY="..." scripts/check-review.sh BASE
# Everyone here shares one GitHub account, so this shows that a review
# was recorded, not who did it. A pull request can also change this script, so it stops accidents, not intent.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
# File names can hold any byte, and grep skips what it cannot read as text.
export LC_ALL=C

base="${1:?usage: check-review.sh BASE}"
head="$(git rev-parse HEAD)"
failed=0
fail() {
  echo "FAIL: $1" >&2
  failed=1
}

# The title becomes the commit on main, so it follows the same rules as a commit message.
message="$(mktemp)"
trap 'rm -f "$message"' EXIT
printf '%s\n' "${PR_TITLE:-}" >"$message"
# The hook lets git's own messages through (Merge, Revert, fixup!), so the shape is checked here too.
if ! [[ "${PR_TITLE:-}" =~ ^(feat|fix|chore|refactor|docs|test|style|perf|build|ci|revert)(\([^\)]+\))?!?:\  ]] ||
  ! bash .github/verasic-governance/hooks/commit-msg "$message"; then
  fail "the pull request title breaks the commit convention"
fi

# The title stays on main for good, so private data in it counts too.
python3 scripts/check_private.py --text "${PR_TITLE:-}" || failed=1

# HTML comments are removed first, so the example in the template does not count.
body="$(printf '%s' "${PR_BODY:-}" | tr -d '\r' | python3 -c 'import re, sys; print(re.sub(r"<!--.*?(-->|\Z)", "", sys.stdin.read(), flags=re.S))')"

# Work that no issue knows about disappears from the board, so each change names one.
grep -qiE '^((closes|fixes|resolves|part of) #[0-9]+|no issue: [^<[:space:]].*)' <<<"$body" ||
  fail "the description needs a line such as: Closes #12, Part of #12, or No issue: <reason>"

# After a security review, tests may still be added, and changed outside the server, whose tests guard
# the walls between households. The code review always covers the last commit.
only_tests_since() {
  local sha rest status=0
  sha="$(git rev-parse --verify --quiet "$1^{commit}")" || return 1
  git merge-base --is-ancestor "$sha" HEAD || return 1
  # Not a commit that is on the base already, because nobody read this change there.
  ! git merge-base --is-ancestor "$sha" "$base" || return 1
  # The branch must start where it started then. Otherwise a merge of main could undo what main fixed since.
  [[ "$(git merge-base "$sha" "$base")" == "$(git merge-base HEAD "$base")" ]] || return 1
  rest="$(git diff -z --name-status --no-renames "$sha" HEAD | tr '\n\0' '?\n' | paste - - |
    grep -avE $'^(A\t(apps|packages)|M\t(apps/web|packages))/[^\t]*\\.(test|spec)\\.tsx?$')" || status=$?
  [[ "$status" -eq 1 && -z "$rest" ]]
}

reviewed() {
  local kind="$1" sha
  while read -r sha; do
    [[ "$head" == "$sha"* ]] && return 0
    [[ "$kind" == security ]] && only_tests_since "$sha" && return 0
  done < <(sed -nE "s/^Reviewed: $kind, ([0-9a-f]{7,40}), no blocking findings([.,;] .*|\.)?$/\1/p" <<<"$body")
  return 1
}

# -z keeps git from quoting unusual names. The list on the base counts as well,
# so that a change cannot take its own files off the list.
patterns="$(mktemp)"
trap 'rm -f "$message" "$patterns"' EXIT
{
  cat scripts/risky.txt 2>/dev/null || true
  echo
  git show "$base:scripts/risky.txt" 2>/dev/null || true
} | grep -vE '^[[:space:]]*(#|!|$)' >"$patterns" || true
[[ -s "$patterns" ]] || fail "scripts/risky.txt has no patterns"
changed="$(git diff -z --name-only --no-renames "$base...HEAD" | tr '\n\0' '?\n')"
# Exceptions come only from the base, so that a change cannot excuse itself.
safe="$(git show "$base:scripts/risky.txt" 2>/dev/null | sed -n 's/^!//p')" || safe=""
if [[ -n "$safe" ]]; then
  changed="$(grep -avxFf <(printf '%s\n' "$safe") <<<"$changed")" || [[ "$?" -eq 1 ]] || fail "the exceptions in scripts/risky.txt cannot be read"
fi
status=0
risky="$(grep -aiEf "$patterns" <<<"$changed")" || status=$?
[[ "$status" -le 1 ]] || fail "scripts/risky.txt has a pattern that grep cannot read"

reviewed code || fail "no code review of ${head:0:7}. Add a line to the description: Reviewed: code, ${head:0:7}, no blocking findings"
if [[ -n "$risky" ]] && ! reviewed security; then
  fail "no security review of ${head:0:7}. Add a line to the description: Reviewed: security, ${head:0:7}, no blocking findings"
  echo "These paths make the change risky (scripts/risky.txt):" >&2
  sed 's/^/  /' <<<"$risky" >&2
fi

[[ "$failed" -eq 0 ]] || exit 1
echo "check-review: passed"
