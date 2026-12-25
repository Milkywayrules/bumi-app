# Design skills for the crew

Which working method makes screens by an AI crew look professional, and which existing skills help? Researched on 24 December 2026 with the `verasic-deep-research` skill at standard depth: two helpers searched, a third tried to refute the result, and the lead opened every cited source again.

## Answer

We wrote two skills of our own, [kabumi-design-screen](/.claude/skills/kabumi-design-screen/SKILL.md) and [kabumi-check-design](/.claude/skills/kabumi-check-design/SKILL.md), and copied one for the last polish. The public skills with the most users are made for marketing pages, or bring hooks and programs that we don't want in every session.

The method: decide the structure in grey before the look, compare several versions, write the look down as decisions, look at the real picture, let fresh eyes find the defects, and leave taste to the owner.

## Reasoning

**Structure first, and more than one.** In a blind test with 194 experts, weaker AI tools fell back on generic templates [S1]. People who made several advertisements in parallel got better ratings from experts than people who improved one at a time [S7]. People who see a single design rate it higher and criticise less [S8]. Nielsen Norman Group advises three to five rough versions and merging the best parts [S9].

**Decisions, checked in the picture.** In 120 interfaces made by AI tools, about a quarter of the stated design reasons were not present on the screen [S5]. So each decision needs a place in the render. References help, but one strong example makes people copy it [S6], which is why we ask for several from different fields.

**A critic who did not make it.** Models are too kind to their own work, and a middle version was often better than the last [S2]. In one test, three rounds improved pages by up to 17.8%, judged by a model [S3]. In another, feedback got less useful with each round [S4]. Three rounds are our budget, not a proven best.

**Models are poor judges of taste.** On fine choices the best model agreed with designers 57.7% of the time, and designers disagree among themselves too [S10]. Models also prefer a position in a pair [S11], [S12]. So our judge names defects that can be pointed at, pairs are shown in both orders, and the owner decides.

**Object drawings are the hardest part.** Drawing code gets worse as pictures get more complex [S13], and revising it from a render is unreliable [S14]. 3D objects written as code have their own faults, such as loose parts [S15]. No source compares the ways directly, so the skill asks to try two ways on three objects. Fixing one light for all comes from illustration guides [S16].

**The floor for all ages.** One or two big elements at most [S17], labels that are always visible [S18], targets of 48 px [S19] and enough contrast [S20]. An Indonesian study with people from 60 to 80 also recommends large icons with captions [S21].

**Prototypes.** Code makes them realistic, and that code is not for production [S22]. Movement stays below 400 ms [S23].

### Existing skills

| Skill | License | What we did | Why |
| --- | --- | --- | --- |
| frontend-design, design:design-critique | available as plugins | Use as they are | Good on direction and on questions for a critique, but no steps for structure or for object drawings |
| [make-interfaces-feel-better](https://github.com/jakubkrehel/make-interfaces-feel-better) | MIT | Copied | Short, concrete, no hooks or programs |
| [impeccable](https://github.com/pbakaus/impeccable) | Apache-2.0 | Learned from it | The best text on designing working apps. It brings hooks and downloads a program |
| [taste-skill](https://github.com/Leonxlnx/taste-skill) | MIT | Learned from it | Strong on drawing objects. Made for websites, and brings a hook |
| [emilkowalski/skills](https://github.com/emilkowalski/skills) | MIT | Learned from it | Worst-case data, showing variants, learning from corrections |
| [ui-ux-pro-max](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill), [claude-wireframe-skill](https://github.com/magdoub/claude-wireframe-skill) | MIT | Left out | The first is a large catalog of styles, which invites picking a ready-made look. The second makes five full versions in one go, with colors added in the same run |

## Confidence

**Overall: 65/100.** Scores are structured estimates, not statistics.

| Code | Axis | What it measures |
| --- | --- | --- |
| SQ | Source quality | Authority of the sources |
| EC | Evidence convergence | Independent sources that agree |
| CG | Claim grounding | How directly the text supports the claim |
| CO | Coverage | Scope, time and alternatives |
| VR | Verification rigor | How well we could check it |

| Claim | SQ | EC | CG | CO | VR | Score | Weakest |
| --- | --- | --- | --- | --- | --- | --- | --- |
| C1. Compare several structures before finishing one. | 80 | 70 | 65 | 50 | 80 | **70** | CO |
| C2. Write the look down as decisions, take references from several fields, and check each decision in the render. | 55 | 50 | 60 | 50 | 80 | **59** | EC |
| C3. A fresh critic and up to three rounds help, and the best version is not always the last. | 60 | 60 | 65 | 50 | 80 | **63** | CO |
| C4. Models can find defects in a picture but are weak judges of taste. | 60 | 75 | 80 | 65 | 80 | **72** | SQ |
| C5. Fix camera, light and scale for all objects, and keep shapes simple. | 60 | 45 | 55 | 40 | 80 | **56** | CO |
| C6. One leading element, visible labels, 48 px targets and readable text. | 85 | 65 | 75 | 65 | 75 | **73** | EC |
| C7. A prototype needs real behaviour, and its code is thrown away. | 75 | 45 | 65 | 45 | 70 | **60** | EC |

## Conflicts

- **Do more rounds help?** Yes for web pages in one study [S3], less with each round in another [S4]. We stop at three, or earlier when no defect can be pointed at.
- **Picture or code?** For whole web apps, models judge better when they also see the code [S12]. Our judge sees only the picture, because it answers a different question: what does a person see? Behaviour is checked separately.
- **Text size for older people:** sources range widely and use different units. We take 16 px as the floor and test at 200%.

## Unverified

- No study tests our whole procedure. In one first use, on Kabumi's own home screen, the fresh judge helped most, followed by the lo-fi rule about what comes first and the list of hard states. The steps for choosing a look, comparing versions and polishing are untried. This was one designer and one screen, without a comparison.
- We found no fair test of public design skills with human judges.
- Maker, critic and judge may be the same model, with the same blind spots. Only people from real households can close that gap.
- Several web pages were read through a tool that returns extracts, so their wording was not compared with the raw page.

## References

- [S1] [UI-Bench](https://arxiv.org/pdf/2508.20410), T1, accessed 2026-12-24
- [S2] [Harness design for long-running apps](https://www.anthropic.com/engineering/harness-design-long-running-apps), T1, accessed 2026-12-24
- [S3] [Vision-Guided Iterative Refinement for Frontend Code Generation](https://arxiv.org/abs/2604.05839), T1, accessed 2026-12-24
- [S4] [Generating Automatic Feedback on UI Mockups with Large Language Models](https://arxiv.org/pdf/2403.13139), T1, accessed 2026-12-24
- [S5] [Design Theater](https://arxiv.org/pdf/2607.22928), T1, accessed 2026-12-24
- [S6] [The Effects of Generative AI on Design Fixation and Divergent Thinking](https://arxiv.org/pdf/2403.11164), T1, accessed 2026-12-24
- [S7] [Parallel prototyping, Dow et al., 2010](https://hci.stanford.edu/publications/2010/parallel-prototyping/ParallelPrototyping2010-submitted.pdf), T0, accessed 2026-12-24
- [S8] [Getting the Right Design and the Design Right, Tohidi et al., 2006](https://cs.uwaterloo.ca/~jianzhao/cs449-649/files/right-design.pdf), T0, accessed 2026-12-24
- [S9] [Parallel and iterative design, Nielsen Norman Group](https://www.nngroup.com/articles/parallel-and-iterative-design/), T1, accessed 2026-12-24
- [S10] [DesignPref](https://arxiv.org/pdf/2511.20513), T1, accessed 2026-12-24
- [S11] [TASTE](https://arxiv.org/pdf/2605.20731), T1, accessed 2026-12-24
- [S12] [WebDevJudge](https://arxiv.org/pdf/2510.18560), T1, accessed 2026-12-24
- [S13] [SVGenius](https://arxiv.org/pdf/2506.03139), T1, accessed 2026-12-24
- [S14] [Evaluating Constrained Iterative Refinement for SVG](https://arxiv.org/pdf/2608.28678), T1, accessed 2026-12-24
- [S15] [3DCodeBench](https://arxiv.org/pdf/2606.01057), T1, accessed 2026-12-24
- [S16] [IBM Design Language, isometric style](https://www.ibm.com/design/language/illustration/isometric-style/design), T0, accessed 2026-12-24
- [S17] [Visual hierarchy, Nielsen Norman Group](https://www.nngroup.com/articles/visual-hierarchy-ux-definition/), T1, accessed 2026-12-24
- [S18] [Icon usability, Nielsen Norman Group](https://www.nngroup.com/articles/icon-usability/), T1, accessed 2026-12-24
- [S19] [Touch target size, Android Accessibility Help](https://support.google.com/accessibility/android/answer/7101858?hl=en), T0, accessed 2026-12-24
- [S20] [WCAG 2.2](https://www.w3.org/TR/WCAG22/), T0, accessed 2026-12-24
- [S21] [A health app for older Indonesians, Hawini et al., 2022](https://jutei.ukdw.ac.id/index.php/jurnal/article/download/213/70), T0, accessed 2026-12-24
- [S22] [Making prototypes, GOV.UK](https://www.gov.uk/service-manual/design/making-prototypes), T0, accessed 2026-12-24
- [S23] [Duration and easing, Material Design 1](https://m1.material.io/motion/duration-easing.html), T1, accessed 2026-12-24

## Recommendation

Use the two skills on every screen, starting with the rework of the home screen. Before the first launch, let about five people of different ages try the main tasks on their own phones. Judge the skills again after three finished screens, and delete the steps that changed nothing.
