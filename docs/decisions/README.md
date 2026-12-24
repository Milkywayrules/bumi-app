# Decisions

One file for each decision. `bash scripts/list.sh` prints them in one line each. Start with the [founding decisions](2026-12-24-founding-decisions.md).

Create `YYYY-MM-DD-<slug>.md`:

```markdown
# <The decision as a sentence>

- Status: proposed | accepted | replaced by [<title>](<file>)
- Decided by: owner | captain | <crew member>

## Why

## What we rejected

## What would make us reopen this
```

To change a decision, write a new file and set the old one to `replaced by`. The old text stays, because its reasons are still useful.
