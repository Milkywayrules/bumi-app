#!/usr/bin/env bash
# Repository checks that need no installed packages. CI runs this same script.
#   scripts/check.sh                 check files
#   scripts/check.sh --commits BASE  also check commit messages in BASE..HEAD
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

commit_hook=".github/verasic-governance/hooks/commit-msg"
no_reply='^(noreply@(anthropic|github)\.com|[^@[:space:]]+@users\.noreply\.github\.com)$'
failed=0
fail() {
  echo "FAIL: $1" >&2
  failed=1
}

check_shell() {
  local file
  while IFS= read -r -d '' file; do
    [[ -f "$file" ]] || continue
    bash -n "$file" || fail "$file has a shell syntax error"
  done < <(git ls-files -z --cached --others --exclude-standard -- '*.sh' '.github/verasic-governance/hooks/*')
}

check_files() {
  python3 - <<'PY' || failed=1
import json, os, re, subprocess, sys
from urllib.parse import unquote

files = [f for f in subprocess.run(
    ["git", "ls-files", "-z", "--cached", "--others", "--exclude-standard"],
    check=True, capture_output=True, text=True).stdout.split("\0") if f and os.path.isfile(f)]
errors = []


def without_code_blocks(path):
    text = open(path, encoding="utf-8").read()
    return re.sub(r"^[ \t]*(```|~~~).*?^[ \t]*\1", "", text, flags=re.S | re.M)


def anchors(path):
    found = set()
    for heading in re.findall(r"^#{1,6}\s+(.+?)\s*$", without_code_blocks(path), flags=re.M):
        slug = re.sub(r"\[([^\]]*)\]\([^)]*\)", r"\1", heading).lower()
        slug = re.sub(r"[^\w\- ]", "", slug).replace(" ", "-")
        candidate, n = slug, 0
        while candidate in found:
            n += 1
            candidate = f"{slug}-{n}"
        found.add(candidate)
    return found


# The link itself is not printed, because it could hold something private.
def line_of(path, link):
    return next((n for n, line in enumerate(open(path, encoding="utf-8"), 1) if link in line), "?")


for path in files:
    if path.endswith(".json") and not os.path.basename(path).startswith("tsconfig"):
        try:
            json.load(open(path, encoding="utf-8"))
        except ValueError as error:
            errors.append(f"{path} is not valid JSON: {error}")
    if path.endswith(".md"):
        text = re.sub(r"`[^`\n]*`", "", without_code_blocks(path))
        for link in re.findall(r"\]\(<?([^)>\s]+)>?(?:\s+\"[^\"]*\")?\)", text):
            if re.match(r"[a-z][a-z0-9+.-]*:", link, flags=re.I):
                continue
            target, _, anchor = unquote(link).partition("#")
            base = "." if target.startswith("/") else os.path.dirname(path)
            full = os.path.normpath(os.path.join(base, target.lstrip("/"))) if target else path
            if not os.path.exists(full):
                errors.append(f"{path}:{line_of(path, link)} links to a file that does not exist")
            elif anchor and full.endswith(".md") and anchor not in anchors(full):
                errors.append(f"{path}:{line_of(path, link)} links to a heading that does not exist")

skills = ".claude/skills"
for name in sorted(os.listdir(skills)) if os.path.isdir(skills) else []:
    folder = os.path.join(skills, name)
    if not os.path.isdir(folder):
        continue
    path = os.path.join(folder, "SKILL.md")
    copied = os.path.isfile(os.path.join(folder, "LICENSE"))
    if not name.startswith("kabumi-") and not copied:
        errors.append(f"{folder} must start with kabumi-, or hold the LICENSE of the skill it was copied from")
    if os.path.islink(folder):
        errors.append(f"{folder} must be a folder, not a link")
    if copied:
        rows = open("docs/skills.md", encoding="utf-8").read().splitlines()
        if not any(f"skills/{name}/" in row and re.search(r"at commit `[0-9a-f]{7,40}`", row) for row in rows):
            errors.append(f"{folder} is copied, so a table row in docs/skills.md must say where it comes from, at commit `...`")
        for root, folders, names in os.walk(folder):
            for extra in folders + names:
                full = os.path.join(root, extra)
                if os.path.islink(full) or extra.startswith(".") or (extra == "SKILL.md" and root != folder) or (extra in names and full != os.path.join(folder, "LICENSE") and not extra.endswith(".md")):
                    errors.append(f"{full}: a copied skill holds only its SKILL.md, other Markdown and its LICENSE")
                elif extra.endswith(".md") and extra in names and re.search(r"!`|`{3,}\s*!|^[\"']?hooks\b[\"']?\s*:", open(full, encoding="utf-8").read(), flags=re.M):
                    errors.append(f"{full}: a copied skill must not bring hooks or commands that run by themselves")
    if not os.path.isfile(path):
        errors.append(f"{folder} has no SKILL.md")
        continue
    front = re.match(r"---\n(.*?)\n---\n", open(path, encoding="utf-8").read(), flags=re.S)
    fields = dict(re.findall(r"^([\w-]+):[ \t]*(.*)$", front.group(1), flags=re.M)) if front else {}
    header = [line for line in front.group(1).splitlines() if line.strip()] if front else []
    if copied and any(not re.match(r"(name|description|license): |\s", line) for line in header):
        errors.append(f"{path}: the header of a copied skill holds only name, description and license")
    if fields.get("name", "").strip("\"' ") != name:
        errors.append(f"{path} needs a name that matches its folder")
    if not fields.get("description", "").strip():
        errors.append(f"{path} needs a description")

# Decisions and lessons share one shape, so that a list can be made from them.
for path in files:
    folder, name = os.path.split(path)
    if folder not in ("docs/decisions", "docs/lessons") or name == "README.md":
        continue
    text = open(path, encoding="utf-8").read()
    states = "proposed|accepted|replaced by \\[.+" if folder.endswith("decisions") else "open|covered by .+|retired"
    if not re.fullmatch(r"\d{4}-\d\d-\d\d-[a-z0-9-]+\.md", name):
        errors.append(f"{path} must be named YYYY-MM-DD-<slug>.md")
    if not re.match(r"# .+\n\n- Status: (" + states + r")\n", text):
        errors.append(f"{path} must start with a title and a status. See {folder}/README.md")

for error in errors:
    print(f"FAIL: {error}", file=sys.stderr)
sys.exit(bool(errors))
PY
}

# Runs the commit hook on a copy. The hook removes attribution lines instead of
# rejecting them, so a changed copy also counts as a failure.
check_message() {
  local label="$1" message="$2" tmp
  tmp="$(mktemp)"
  printf '%s\n' "$message" >"$tmp"
  if ! bash "$commit_hook" "$tmp"; then
    fail "$label breaks the commit convention"
  elif [[ "$(cat "$tmp")" != "$message" ]]; then
    fail "$label has an attribution line"
  fi
  rm -f "$tmp"
}

check_commits() {
  local base="$1" commits commit
  if ! commits="$(git rev-list --no-merges "$base..HEAD")"; then
    fail "cannot list the commits after $base"
    return
  fi
  for commit in $commits; do
    check_message "commit ${commit:0:9}" "$(git log -1 --format=%B "$commit")"
  done
}

# Commits are public, so an author or committer may only use a no-reply address.
# The address itself is not printed, because the logs of CI are public too.
# Without a base only the last commit counts, or one old mistake would keep main red for good.
check_people() {
  local list commit author committer
  if ! list="$(git log "$@" --format='%H%n%ae%n%ce')"; then
    fail "cannot read the commits"
    return
  fi
  while IFS= read -r commit && IFS= read -r author && IFS= read -r committer; do
    if ! [[ "$author" =~ $no_reply && "$committer" =~ $no_reply ]]; then
      fail "commit ${commit:0:9} shows a personal email address. How to fix it: CONTRIBUTING.md, Commits"
    fi
  done <<<"$list"
}

base=""
if [[ "${1:-}" == "--commits" ]]; then
  base="${2:?--commits needs a base, such as origin/main}"
elif [[ $# -gt 0 ]]; then
  echo "check: unknown argument: $1" >&2
  exit 2
fi

check_shell
check_files
python3 scripts/check_private.py --self-test || failed=1
python3 scripts/check_private.py "$base" || failed=1
python3 .claude/skills/kabumi-write-like-a-human/scripts/check_text.py --self-test >/dev/null || fail "the self-test of check_text.py fails"
python3 scripts/board.py --self-test || failed=1
if command -v node >/dev/null; then
  node scripts/build-crew.mjs --check || failed=1
  node --test scripts/build-crew.test.mjs >/dev/null || fail "the tests of build-crew.mjs fail. Run: node --test scripts/build-crew.test.mjs"
  node scripts/check-layout.mjs >/dev/null || fail "the layout check fails. Run: node scripts/check-layout.mjs"
  # These tests open a browser for half a minute, so outside CI they run only when the tool changed.
  # What they said is shown, because on a slow computer they can fail once and then never again.
  look=".claude/skills/kabumi-check-design"
  if [[ -z "${CI:-}" && -z "$(git status --porcelain -- "$look")" ]] && git diff --quiet "${base:-origin/main}" HEAD -- "$look" 2>/dev/null; then
    echo "check: skipped the tests of look.mjs, because it did not change. CI runs them"
  else
    said="$(node --test .claude/skills/kabumi-check-design/scripts/look.test.mjs 2>&1)" || { echo "$said" >&2; fail "the tests of look.mjs fail. Run: node --test .claude/skills/kabumi-check-design/scripts/look.test.mjs"; }
  fi
else
  fail "node is needed to check the crew files and the design tool"
fi
bash scripts/check-review.test.sh || fail "the tests of scripts/check-review.sh fail"
[[ -z "$base" ]] || check_commits "$base"
if [[ -n "$base" ]]; then check_people "$base..HEAD"; else check_people -1; fi

if [[ "$failed" -ne 0 ]]; then
  echo "check: failed" >&2
  exit 1
fi
echo "check: passed"
