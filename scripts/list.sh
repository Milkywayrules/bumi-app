#!/usr/bin/env bash
# Prints one line for each decision and lesson, newest first, made from the files themselves.
#   scripts/list.sh           current decisions and open lessons
#   scripts/list.sh --all     also what was replaced, covered or retired
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../docs"
for folder in decisions lessons; do
  echo "$folder:"
  find "$folder" -name '20*.md' | sort -r | while IFS= read -r file; do
    status="$(sed -n '3s/^- Status: //p' "$file")"
    [[ "${1:-}" != "--all" && "$status" =~ ^(replaced|covered|retired) ]] && continue
    printf '  %s\n    docs/%s (%s)\n' "$(sed -n '1s/^# //p' "$file")" "$file" "$status"
  done
done
