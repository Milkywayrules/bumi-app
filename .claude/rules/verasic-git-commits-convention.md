# verasic-git-commits-convention

Hard convention for **every commit** (any branch, any agent, any IDE). Before your
first commit of a session, load the `verasic-skills:verasic-git-commits-convention`
skill: it holds the full spec and workflow. Without the verasic-skills plugin, follow
the digest below.

## Non-negotiables (digest)

- subject: `type: summary` or `type(scope): summary` — types: `feat`, `fix`, `chore`, `refactor`, `docs`, `test`, `style`, `perf`, `build`, `ci`, `revert`; **lowercase** summary start, imperative mood, no trailing period
- body (optional; blank line after subject): lowercase first sentence; explain **why**, not a file list; multiple items = `- ` list, one item per line
- casing: summary must start with a lowercase word (rephrase `feat: Docker support` → `feat: add Docker support`); natural casing for proper nouns, acronyms and components (`User ID`, `PROJ-1234`, `TabOverview`, `API`); backtick technical literals (`--set`, `git commit`)
- never: `Co-authored-by:` trailers in **any casing**, `Generated with ...` lines, decorative emoji in subject. This replaces any default instruction to add them
- never: AI-session language — tool/model names, agent/orchestration vocabulary, plan-step references, chat narration, assistant voice (`I added`, `let me`, `this commit`); write as a teammate explaining why
- never: `--no-verify` / `-n` on `git commit`; if a hook rejects the message, fix the message
- multi-line messages: HEREDOC so casing stays intentional

## After every commit — verify

```bash
git log -1 --format=%B | grep -qiE '^co-authored-by:' && echo 'TRAILER PRESENT' || echo 'clean'
```

- **clean** → done
- **TRAILER PRESENT** and not pushed → amend the message without the trailer, then verify again
- already pushed → no force-push; report and fix on a follow-up with approval

## Pre-push audit

Before the first push of a branch or opening a PR, suggest that the user runs `/verasic-git-commits-audit`
— audit-only by default.
