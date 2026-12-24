# Skills

## What we use

| Plugin | Use it for |
| --- | --- |
| [verasic-skills](https://github.com/Milkywayrules/verasic-skills) | Deep research, code and security review, commit rules, GitHub governance |
| [dioilham-skills](https://github.com/Milkywayrules/dioilham-skills) | Short conversation commands, such as recaps, open items and decisions |
| [mattpocock-skills](https://github.com/mattpocock/skills) | Questioning a plan, test-driven development, debugging, writing for agents |

Our threads get them from the owner's claude.ai account, which is [how plugins reach project threads](https://code.claude.com/docs/en/claude-projects.md). We do not copy them, because a copy would list every skill twice and fall behind. If a session lacks them, install them in Claude Code:

```text
/plugin install verasic-skills --marketplace Milkywayrules/verasic-skills
/plugin install dioilham-skills --marketplace Milkywayrules/dioilham-skills
/plugin install mattpocock-skills --marketplace mattpocock/skills
```

This repository holds the parts that a plugin cannot provide: the always-on rules in `.claude/rules/` and the git hooks in `.github/verasic-governance/hooks/`. Refresh them after verasic-skills changes.

## Our own

| Skill | Use it for |
| --- | --- |
| [bumi-write-like-a-human](../.claude/skills/bumi-write-like-a-human/SKILL.md) | Every text that people read, in Indonesian and English |

## Writing our own

Write a skill when the same procedure has come up twice, or when a mistake keeps returning and steps would prevent it. A fact belongs in documentation, and anything a script can check belongs in a script. Someone who did not write the skill tries it on a real task before it is merged.

What we take from the two reference repositories:

| From | Pattern |
| --- | --- |
| Both | One folder for each skill, named after its command, with a shared prefix. Ours is `bumi-`. |
| Both | `disable-model-invocation: true` for a command that only a person should start. |
| dioilham-skills | A short skill fits one screen: one line on the situation, then the exact shape of the answer. |
| dioilham-skills | The name says what the person means, such as `dio-stop-exploring-pick-one`. |
| verasic-skills | A long skill keeps the steps in `SKILL.md` and moves details to `references/`, each with one clear moment to read it. |
| verasic-skills | A rule that a machine can check becomes a script with a test. |
| verasic-skills | Anything that changes a repository shows a plan first and acts after a yes. |

We leave out their integrity hashes and version files. Those protect skills that strangers install, and ours ship with the repository.

```markdown
---
name: bumi-<what-it-does>
description: <What it does>. Use when <the situations that should start it>.
---

<One line on the situation and the goal.>

1. <Step, with a way to tell that it is done.>

## Rules

- <Only what an agent would otherwise get wrong.>
```
