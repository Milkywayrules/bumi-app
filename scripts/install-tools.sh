#!/usr/bin/env bash
# Installs the exact Node and pnpm that the code needs, without touching the system.
#   tools="$(bash scripts/install-tools.sh)" && eval "$tools"   puts them first in this shell
# CI and the threads use this same script. The versions stand in .node-version and package.json.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

node_version="$(<.node-version)"
# From https://nodejs.org/dist/v<version>/SHASUMS256.txt. Change them together with .node-version.
case "$(uname -s)-$(uname -m)" in
  Linux-x86_64) platform=linux-x64 sum=382e7f8a496c242fcfa2063d23d7904cb5b0629a6cb059e26548f047511e41ae ;;
  Linux-aarch64) platform=linux-arm64 sum=47740c479c839dec174bfffccda8207540211c4d33031759fa168472f2fa6420 ;;
  Darwin-arm64) platform=darwin-arm64 sum=6c0bb15defe2f5ce840456c1fbb47a9e53a5783ae6a6da0014b73bb81f0d2d20 ;;
  *)
    echo "install-tools: no Node for this system here. Install Node $node_version yourself" >&2
    exit 1
    ;;
esac

home="${XDG_CACHE_HOME:-$HOME/.cache}/app-tools/node-$node_version"
if [[ ! -x "$home/bin/node" ]]; then
  tmp="$(mktemp -d)"
  trap 'rm -rf "$tmp"' EXIT
  curl -fsSL --retry 3 -o "$tmp/node.tar.xz" "https://nodejs.org/dist/v$node_version/node-v$node_version-$platform.tar.xz"
  if command -v sha256sum >/dev/null; then got="$(sha256sum "$tmp/node.tar.xz")"; else got="$(shasum -a 256 "$tmp/node.tar.xz")"; fi
  if [[ "${got%% *}" != "$sum" ]]; then
    echo "install-tools: the download of Node does not match its checksum" >&2
    exit 1
  fi
  mkdir -p "$tmp/node" "$(dirname "$home")"
  tar -xJf "$tmp/node.tar.xz" -C "$tmp/node" --strip-components=1
  rm -rf "$home"
  mv "$tmp/node" "$home"
fi
export PATH="$home/bin:$PATH"

pnpm_version="$(node -p 'require("./package.json").packageManager.split("@")[1]')"
if [[ "$("$home/bin/pnpm" --version 2>/dev/null || true)" != "$pnpm_version" ]]; then
  npm install --global --ignore-scripts --no-audit --no-fund "pnpm@$pnpm_version" >&2
fi

echo "export PATH=\"$home/bin:\$PATH\""
if [[ -n "${GITHUB_PATH:-}" ]]; then echo "$home/bin" >>"$GITHUB_PATH"; fi
