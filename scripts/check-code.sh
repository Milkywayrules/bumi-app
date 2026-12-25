#!/usr/bin/env bash
# Checks the code: format, lint, layout, types and tests. CI runs this same script in parts, side by side.
# It needs `pnpm install` first. scripts/check.sh checks everything else.
#
#   bash scripts/check-code.sh                      everything
#   bash scripts/check-code.sh code                 all but the browser tests of the web app
#   bash scripts/check-code.sh browser [--shard=1/2]  only those, or a part of them
set -uo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

part="${1:-all}"
shift || true
case "$part" in
  all | code | browser) ;;
  *)
    echo "check-code: unknown part: $part" >&2
    exit 2
    ;;
esac

failed=0
step() {
  local name="$1"
  shift
  echo "== $name"
  "$@" || {
    echo "FAIL: $name" >&2
    failed=1
  }
}

types() {
  local project count=0 bad=0
  for project in packages/*/tsconfig.json apps/*/tsconfig.json; do
    [[ -f "$project" ]] || continue
    count=$((count + 1))
    pnpm exec tsc -p "$project" || bad=1
  done
  [[ "$count" -gt 0 && "$bad" -eq 0 ]]
}

# Shows the output only when it failed.
quiet() {
  local output
  output="$("$@" 2>&1)" || {
    printf '%s\n' "$output"
    return 1
  }
}

code() {
  step "format" pnpm exec oxfmt --check
  step "lint" pnpm exec oxlint --deny-warnings
  step "layout" node scripts/check-layout.mjs
  step "tests of the layout check" node --test --test-reporter=dot scripts/check-layout.test.mjs
  step "types" types
  step "tests" pnpm exec vitest run
  step "playground build" quiet pnpm --silent --filter @app/ui build:storybook
  step "every story" pnpm --silent --filter @app/ui test:browser
}

browser() {
  step "web build" quiet pnpm --silent --filter @app/web build
  step "browser tests" pnpm --silent --filter @app/web test:browser "$@"
}

[[ "$part" == browser ]] || code
[[ "$part" == code ]] || browser "$@"

if [[ "$failed" -ne 0 ]]; then
  echo "check-code: failed" >&2
  exit 1
fi
echo "check-code: passed"
