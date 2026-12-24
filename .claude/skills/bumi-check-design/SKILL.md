---
name: bumi-check-design
description: Checks a rendered screen or prototype by its real picture, with measurements and a fresh judge who knows nothing about it. Use before showing any design to the owner, after a visual change, to compare two versions, or when asked for a design critique.
---

# Check a design

Makers are too kind to their own work. This check looks at the picture first, with fresh eyes, and at the code last.

1. **Take the pictures.**

   ```bash
   node .claude/skills/bumi-check-design/scripts/look.mjs <file.html or http://localhost:…> --out /tmp/look
   ```

   Add `--dark` for the dark theme and `--text 200` for enlarged text. If `text_grew` is then false, sizes are fixed in px and ignore a person's setting. It needs Chrome and Node 22, and opens only local files and local servers. For each width it writes `phone.png` or `desktop.png`, a `-whole.png` of the full page, a `-sheet.png` (normal, blurred, grey, thumbnail) and `measures.json`.

2. **Look yourself.** Open the sheet. Which thing wins when it is blurred? Is it the first thing from the brief?
3. **Ask a fresh judge.** Start a helper that has seen neither the design nor your opinion. If you cannot start one, ask whoever gave you the task. Give it only the picture and the text of [references/judge.md](references/judge.md). To compare versions, follow [references/compare.md](references/compare.md).
4. **Read the measurements.** Each line is a question, not a verdict. Fix it or say why it is right.
5. **Check behaviour separately.** A picture cannot show keyboard use, focus, names for screen readers or going back. For a prototype, follow [its test list](../bumi-design-screen/references/prototype.md#test-it).
6. **Report** in the shape below, worst first.

## Findings

| Level | Meaning |
| --- | --- |
| Blocking | The person misses the first thing, cannot finish the task, reads something wrong, or it breaks the floor in [hi-fi.md](../bumi-design-screen/references/hi-fi.md#floor) |
| Should fix | It looks unfinished, says something twice, or does not belong to the look |
| Small | Polish |

Each finding names the place in the picture, what a person sees or misses, and the smallest fix. Leave out anything that cannot be pointed at.

```markdown
Checked: <file or address>, <widths, themes, text sizes>
Judge saw: <what it is, what comes first, what to tap>, and the brief wanted <…>
Findings: <level, place, effect, fix>
Not checked: <…>
```

## Rules

- The judge finds defects. It does not decide taste, because models are close to guessing there. The owner decides.
- Stop when no finding can be pointed at in the picture, or after three rounds.
- "No blocking finding" is a fine result. Never invent one.
