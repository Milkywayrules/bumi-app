#!/usr/bin/env bash
# Looks for secrets in the commits after BASE, or in the last commit without one.
#   scripts/check-secrets.sh [BASE]
# Downloads a pinned gitleaks for Linux x64, so CI needs no third-party action.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

version="8.30.1"
sha256="551f6fc83ea457d62a0d98237cbad105af8d557003051f41f3e7ca7b3f2470eb"
range="-1 HEAD"
[[ -z "${1:-}" ]] || range="$1..HEAD"

folder="$(mktemp -d)"
trap 'rm -rf "$folder"' EXIT
curl -fsSL --retry 3 -o "$folder/gitleaks.tar.gz" \
  "https://github.com/gitleaks/gitleaks/releases/download/v$version/gitleaks_${version}_linux_x64.tar.gz"
echo "$sha256  $folder/gitleaks.tar.gz" | sha256sum --check --quiet
tar -xzf "$folder/gitleaks.tar.gz" -C "$folder" gitleaks

# --redact keeps a finding out of the public log.
# gitleaks also succeeds when git failed and it read nothing, so git goes first on its own.
git rev-list $range -- >/dev/null
"$folder/gitleaks" git --no-banner --no-color --redact --ignore-gitleaks-allow --log-opts="$range --text" . 2>&1 | tee "$folder/log"
if grep -q "stderr is not empty" "$folder/log"; then
  echo "FAIL: gitleaks could not read the commits" >&2
  exit 1
fi
