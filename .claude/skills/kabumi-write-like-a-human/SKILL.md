---
name: kabumi-write-like-a-human
description: Writes or fixes text so it sounds like a person, in Indonesian or English. Use when writing or reviewing app text, reminders, emails, errors, help pages, posts or the website, and always before turning one language into the other.
---

Someone reads this text between cooking and picking up the kids. It has to sound like a helpful neighbour: warm, short, and clear about what to do.

1. **Name the reader and the moment.** One person, one place, such as "a mother who opens Telegram at 7 in the morning".
2. **Write each language from the idea.** For Indonesian, read [references/indonesian.md](references/indonesian.md) first, put the English away, and write what you would say to that person. Lengths and examples may differ. Facts must match.
3. **Say the useful thing first.** What is due, when, and what to do. Then stop.
4. **Cut what sounds generated.** Go through the list below.
5. **Say it out loud.** Change every sentence that you would not say to a neighbour.
6. **Run the check.** `python3 .claude/skills/kabumi-write-like-a-human/scripts/check_text.py <file>`, or pipe text into it. It knows a few phrases only, so a clean result does not prove that the text sounds natural.
7. **Learn from corrections.** When the owner changes a line, add the before and after to the table in `references/indonesian.md`, or to the English one below.

## What sounds generated, in both languages

- An opening that announces instead of saying: "Let's talk about", "Here's the thing".
- "It's not X, it's Y", when nobody claimed X.
- A last line that repeats the lesson.
- Exactly three of everything.
- Big words for small things: seamless, powerful, unlock, game changer.
- Cheering for ordinary actions. Saving a bill does not need "Awesome!".

## Rules

- Never blame, shame or scare. A late bill gets a fact and a next step.
- Never invent a person, a review, an experience or a number.
- Money, errors, deletion and security stay plain, with no jokes.
- Kabumi only records. Never write a sentence that sounds as if Kabumi paid something.
- Households differ. Do not assume a mother, a father, children, a religion or who does the chores.

## English corrections

| Before | After | Why |
| --- | --- | --- |
