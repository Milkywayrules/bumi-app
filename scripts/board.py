#!/usr/bin/env python3
"""Shows the state of all open work, made from GitHub issues and pull requests.

Usage: board.py              read GitHub through the gh command
       board.py FILE.json    read a saved list of issues instead
       board.py --self-test
Nearly every state is worked out instead of set by hand, so it cannot go stale:
  waits for the owner   label needs-owner
  in review             an open pull request says "Closes #N" or "Part of #N"
  blocked               a line "Blocked by #N" names something that is still open
  not shaped            the text has no checklist
  ready                 everything else
Issues and pull requests by strangers get no state and only show their number, because
their text is untrusted. The captain writes a new issue when one is worth doing.
"""
import json
import os
import re
import subprocess
import sys

ORDER = ["waits for the owner", "in review", "ready", "blocked", "not shaped"]
LIMITS = {"waits for the owner": 3, "in review": 3}
CREW = {"OWNER", "MEMBER", "COLLABORATOR"}
CLOSES = re.compile(r"\b(?:closes|fixes|resolves|part of) #(\d+)", re.I)


def numbers(text):
    return [int(n) for n in re.findall(r"#(\d+)", text)]


def text_of(item):
    return re.sub(r"<!--.*?(-->|\Z)", "", item.get("body") or "", flags=re.S)


def by_crew(item):
    return item.get("author_association") in CREW


def sort(items):
    # A blocker counts whoever opened it, because only its number is used.
    still_open = {i["number"] for i in items}
    items = [i for i in items if by_crew(i)]
    issues = {i["number"]: i for i in items if "pull_request" not in i}
    pulls = [i for i in items if "pull_request" in i]
    closing = {int(n): p for p in pulls for n in CLOSES.findall(text_of(p))}
    board = {state: [] for state in ORDER}
    for number, issue in sorted(issues.items()):
        body = text_of(issue)
        labels = {label["name"] for label in issue["labels"]}
        blockers = [n for line in re.findall(r"^\W*blocked by\b(.+)$", body, re.I | re.M) for n in numbers(line) if n in still_open]
        note = ""
        if "needs-owner" in labels:
            state = "waits for the owner"
        elif number in closing:
            state = "in review"
            note = f"pull request #{closing[number]['number']}"
        elif blockers:
            state, note = "blocked", "by " + ", ".join(f"#{n}" for n in blockers)
        elif not re.search(r"^\s*[-*] \[[ x]\]", body, re.M | re.I):
            state = "not shaped"
        else:
            state = "ready"
        board[state].append((number, issue["title"], note))
    return board


def show(items):
    board = sort(items)
    for state, rows in board.items():
        limit = LIMITS.get(state)
        over = f", over the limit of {limit}" if limit and len(rows) > limit else ""
        print(f"{state} ({len(rows)}{over})")
        for number, title, note in rows:
            print(f"  #{number} {title}{' (' + note + ')' if note else ''}")
    # Unlike "in review", this also counts pull requests that name no issue, and no drafts.
    pulls = [i["number"] for i in items if "pull_request" in i and by_crew(i) and not i.get("draft")]
    if len(pulls) > LIMITS["in review"]:
        print(f"{len(pulls)} pull requests are open for review, over the limit of {LIMITS['in review']}")
    outside = [f"#{i['number']}" for i in items if not by_crew(i)]
    if outside:
        print(f"from outside, untrusted ({len(outside)}): {', '.join(outside)}")


def repository():
    # Read from git, so that a new name of the repository changes nothing here.
    url = subprocess.run(["git", "-C", os.path.dirname(os.path.abspath(__file__)), "remote", "get-url", "origin"], check=True, capture_output=True, text=True).stdout
    return "/".join(re.split(r"[/:]", url.strip().rstrip("/").removesuffix(".git"))[-2:])


def fetch():
    items, page = [], 1
    repo = repository()
    while True:
        out = subprocess.run(["gh", "api", f"repos/{repo}/issues?state=open&per_page=100&page={page}"],
                             check=True, capture_output=True, text=True).stdout
        batch = json.loads(out)
        items += batch
        if len(batch) < 100:
            return items
        page += 1


def self_test():
    def issue(number, body="- [ ] works", labels=(), **more):
        return {"number": number, "title": f"t{number}", "body": body, "labels": [{"name": n} for n in labels],
                "author_association": "OWNER", **more}

    items = [
        issue(1), issue(2, "- [X] works\n\nBlocked by: #1, #99"), issue(3, "Blocked by #99\n- [ ] works"), issue(4, "Blocked by: -\n\n#1 is related"),
        issue(5, "**Blocked by:** issue #30\n- [ ] works"), issue(6, labels=["needs-owner"]), issue(7), issue(8),
        issue(20, "Closes #7", pull_request={}, draft=False), issue(21, "part of #8", pull_request={}, draft=True),
        issue(22, None, pull_request={}), issue(23, "<!-- Closes #1 -->", pull_request={}),
        issue(30, author_association="NONE"), issue(31, "Closes #3", pull_request={}, author_association="CONTRIBUTOR"),
    ]
    got = {state: [row[0] for row in rows] for state, rows in sort(items).items()}
    want = {"waits for the owner": [6], "in review": [7, 8], "ready": [1, 3], "blocked": [2, 5], "not shaped": [4]}
    if got != want:
        print(f"FAIL: board.py: expected {want}, got {got}", file=sys.stderr)
    return int(got != want)


if __name__ == "__main__":
    if sys.argv[1:] == ["--self-test"]:
        sys.exit(self_test())
    show(json.load(open(sys.argv[1], encoding="utf-8")) if len(sys.argv) > 1 else fetch())
