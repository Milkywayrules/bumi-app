---
name: kabumi-design-screen
description: Designs or reworks a Kabumi screen in stages, from a short brief through lo-fi, look, object drawings, hi-fi and clickable prototype, with a check of the real picture after each stage. Use for any new screen or flow, a wireframe, mockup or prototype, a redesign, or when a design looks generic or amateur.
---

# Design a screen

A weak screen usually comes from jumping from an idea to finished pixels. Automatic checks can all pass while nothing on the screen leads. So decide the order of things first, the look second, and judge the picture at every step.

## Files

| File | Read it |
| --- | --- |
| [templates/brief.md](templates/brief.md) | at stage 1, and fill it in |
| [references/lo-fi.md](references/lo-fi.md) | at stage 2 |
| [references/look.md](references/look.md) | at stage 3 |
| [references/objects.md](references/objects.md) | before you draw or change any object |
| [references/hi-fi.md](references/hi-fi.md) | at stage 4 |
| [references/prototype.md](references/prototype.md) | at stage 5 |
| [references/taste.md](references/taste.md) | at the start, always |

## Stages

Say which stage the request needs and start there. A small change to an approved screen starts at stage 4. A new screen starts at stage 1.

1. **Brief.** Fill in the template. It is done when it names one person, one moment, and the one thing they must see first.
2. **Lo-fi.** Three structures in grey with real wording. It is done when someone who sees only the picture can say what comes first and what to do, and one structure is picked or merged.
3. **Look.** Only when the look is still open. Two or three directions on the same screen with the same content. It is done when the owner has picked.
4. **Hi-fi.** The picked structure in the picked look. It is done when every line of the brief is visible in the render and [kabumi-check-design](../kabumi-check-design/SKILL.md) has no blocking finding.
5. **Prototype.** The main paths really work, with kind and unkind data. It is done when the whole path works by touch, mouse and keyboard at 390 px.
6. **Learn.** Turn every correction from the owner into a line in `references/taste.md`.

## Rules

- **Look at the picture.** After every change that can be seen, render it with `kabumi-check-design` and open the image. Code that reads well proves nothing.
- **Compare with good work.** Put the render beside two or three respected products that solve the same task, and write down what they do better. Learn a principle, never copy a distinctive look.
- **Three rounds at most** at one stage. Keep every version, because the best one is often not the last. If the third is still weak, the idea is wrong, so go back one stage.
- **Never hand over a lone design when the choice is open.** People are kinder and less useful about a single option.
- **The maker does not approve.** A fresh judge checks, and the owner decides taste.
- Text comes from [kabumi-write-like-a-human](../kabumi-write-like-a-human/SKILL.md), from stage 2 on.
- For the last polish of a working interface, use [make-interfaces-feel-better](../make-interfaces-feel-better/SKILL.md).

The reasons and sources are in [the research](/docs/research/design-skills/deep-research-brief.md).
