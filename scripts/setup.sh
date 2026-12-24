#!/usr/bin/env bash
# Prepares a fresh clone. Safe to run more than once.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

hooks=".github/verasic-governance/hooks"
current="$(git config --local core.hooksPath || true)"
if [[ -n "$current" && "$current" != "$hooks" ]]; then
  echo "setup: core.hooksPath is already '$current', left as it is" >&2
  exit 1
fi
git config --local core.hooksPath "$hooks"
echo "setup: git hooks are on ($hooks)"

# Some clones hold only their own branch, and then a diff against origin/main fails.
# The time limit keeps a dead network from blocking the start of a session.
if ! command -v timeout >/dev/null; then
  echo "setup: this system has no timeout command, so run: git fetch origin +refs/heads/main:refs/remotes/origin/main" >&2
elif [[ "$(git rev-parse --is-shallow-repository)" == true ]] &&
  ! GIT_TERMINAL_PROMPT=0 timeout 60 git fetch --quiet --unshallow origin </dev/null 2>/dev/null; then
  echo "setup: this clone is shallow and could not be completed, so comparing with main may fail" >&2
elif ! GIT_TERMINAL_PROMPT=0 timeout 15 git fetch --quiet --no-tags origin \
  "+refs/heads/main:refs/remotes/origin/main" </dev/null 2>/dev/null; then
  echo "setup: could not fetch main, so origin/main may be missing or old" >&2
fi
