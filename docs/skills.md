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
| [kabumi-write-like-a-human](../.claude/skills/kabumi-write-like-a-human/SKILL.md) | Every text that people read, in Indonesian and English |
| [kabumi-design-screen](../.claude/skills/kabumi-design-screen/SKILL.md) | Every new or reworked screen: brief, lo-fi, look, object drawings, hi-fi, prototype |
| [kabumi-check-design](../.claude/skills/kabumi-check-design/SKILL.md) | Every design before the owner sees it: pictures, measurements and a judge with fresh eyes |

## Copied from others

| Skill | Use it for | From |
| --- | --- | --- |
| [make-interfaces-feel-better](../.claude/skills/make-interfaces-feel-better/SKILL.md) | The last polish of a working interface: press, focus, alignment, motion, changing numbers | [jakubkrehel/make-interfaces-feel-better](https://github.com/jakubkrehel/make-interfaces-feel-better) at commit `e692f3a`, MIT |

Copy a skill only when someone needs it now and it knows something that we otherwise get wrong. Every skill's description is loaded in every session. Before you copy one:

1. Read every file of it. Check for hooks, downloads, and instructions that go against ours.
2. Check the license and keep its text in the folder.
3. Leave out hooks, programs and settings for other tools. Write the commit in the table above.
4. Keep only the Markdown files and the license, and change nothing inside them, so that a later version can be compared. Where it differs from our rules, ours win.

## Ready for later

Read, license checked, and not copied. Read all of it again before you copy one, because it may have changed.

| When | Skill | Who | Note |
| --- | --- | --- | --- |
| The first screens of the real app run | viewport-audit from [jakubkrehel/skills](https://github.com/jakubkrehel/skills), MIT | web builder | Finds the widths where a layout breaks. It needs a browser tool in the project |
| A query is slow, or the access rules change | supabase-postgres-best-practices from [supabase/agent-skills](https://github.com/supabase/agent-skills), MIT | data and API builder | Useful on row access and indexes. Some examples only work on Supabase |
| The first posts are planned | social and launch from [coreyhaines31/marketingskills](https://github.com/coreyhaines31/marketingskills), MIT | growth | Made for American software companies. Its claims about numbers and reach have no sources, and several hooks invite made-up stories, which we never write |
| The first video is planned | remotion, a plugin | content studio | Remotion has its own license, separate from the plugin, so read it first |

We also read [impeccable](https://github.com/pbakaus/impeccable), [taste-skill](https://github.com/Leonxlnx/taste-skill) and [Emil Kowalski's skills](https://github.com/emilkowalski/skills). They shaped our own design skills. We did not copy the first two because they bring hooks, and impeccable also downloads a program.

## Writing our own

Write a skill when the same procedure has come up twice, or when a mistake keeps returning and steps would prevent it. A fact belongs in documentation, and anything a script can check belongs in a script. Someone who did not write the skill tries it on a real task before it is merged.

What we take from the two reference repositories:

| From | Pattern |
| --- | --- |
| Both | One folder for each skill, named after its command, with a shared prefix. Ours is `kabumi-`. |
| Both | `disable-model-invocation: true` for a command that only a person should start. |
| dioilham-skills | A short skill fits one screen: one line on the situation, then the exact shape of the answer. |
| dioilham-skills | The name says what the person means, such as `dio-stop-exploring-pick-one`. |
| verasic-skills | A long skill keeps the steps in `SKILL.md` and moves details to `references/`, each with one clear moment to read it. |
| verasic-skills | A rule that a machine can check becomes a script with a test. |
| verasic-skills | Anything that changes a repository shows a plan first and acts after a yes. |

We leave out their integrity hashes and version files. Those protect skills that strangers install, and ours ship with the repository.

```markdown
---
name: kabumi-<what-it-does>
description: <What it does>. Use when <the situations that should start it>.
---

<One line on the situation and the goal.>

1. <Step, with a way to tell that it is done.>

## Rules

- <Only what an agent would otherwise get wrong.>
```
