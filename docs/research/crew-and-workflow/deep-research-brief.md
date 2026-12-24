# Crew and workflow

How should an all-AI crew be organized and run for one owner who writes no code? Researched on 24 December 2026 with the `verasic-deep-research` skill at adversarial depth: four separate helpers searched, read, attacked and judged, in English, Indonesian and Chinese. What we chose is in [the decision](../../decisions/2026-12-24-crew-and-workflow.md).

## Answer

- **Crew:** define every member the owner wants, and wake only those with separate work. A captain gives out the work, builders own a part from code to tests, and reviewers stay apart.
- **Personality:** use it for tone. Keep every step, limit and check in the role.
- **Workflow:** continuous flow with a small limit on open work, one structured backlog, and contracts that change first and alone.
- **Reviews:** one fresh review, a separate security review for risky changes, then a second look at the fixes. Tests are the stronger gate.
- **Learning:** turn mistakes into checks, and drop rules that no longer help.
- **Models:** let members use the model of their thread until we have measured something better.

## Reasoning

### Size and shape

On randomly chosen coding tasks, parallel subagents raised the share of passed hidden tests by about 1 to 5 points, at up to 3.8 times the cost. Hard tasks gained more [S1]. Another study of many setups found effects from +80.8% on work that divides well to -70.0% on sequential planning [S2]. A design with separate workspaces and test-checked merges beat single agents by 14.7 to 25.6 points [S3]. Claude Code's own documentation puts agent teams at about seven times the tokens of a normal session when teammates plan first [S18].

So the number of names matters little. The number of members at work at once matters, and it should follow how separate the work really is.

### Personality

Expert personas lowered accuracy on factual questions from 71.6% to 68.0% [S7]. Personality prompts raised pass rates for code in 23 of 28 combinations, but a model wrote a new personality for each task there [S8]. Neither tested fixed characters like ours. Tone is safe, and quality has to come from the role.

### Working side by side

In a constructed test, one model's changes failed together in 105 of 108 runs, although each passed alone and the merge was clean. Telling the other side exactly what had changed repaired 82% of the runs. The same study warns that reviewed changes from real projects showed very little of this [S4]. In real pull requests, textual conflicts appeared in 19.8% of pairs from the same kind of agent and 41.7% of mixed pairs [S5]. When the shared description lost its detail, two agents' joint result fell from 58% to 25%, and a single agent's from 89% to 56% [S6].

That gives three rules: contract first, one owner for each folder, and a message with the exact change.

### Keeping track

Agents that start fresh may look around, see progress and declare the job done [S15]. In a simulation, shared state together with locks cut duplicate work from 0.78 to 0.00, and locks alone only to 0.64 [S12]. Thread limits given in words are not enforced [S16], and a message from another session is never the owner's consent [S20]. The state of work therefore lives in issues that a check asks for, and not in a chat.

### Reviews

One fresh pass scored better than several rounds, because more rounds added false alarms. That pass still found only about half of the planted errors [S9]. A second kind of model found more of them, 56.7% against 42.7% [S10]. Yet when that other model reviewed and changed Claude's code, the pass rate fell from 91.4% to 82.8% [S11]. In our own first pull request, each of three rounds found real mistakes, some of them made by the fix before. We read fixes again for that reason.

### Learning

Instruction files did not raise success in general and cost over 20% more [S13]. They are context and not enforcement [S19]. One person's record of 118 agent failures concludes that lessons are added faster than they are retired, and should be tested again from time to time [S14]. That lessons should move into checks is our own conclusion, from the first two sources.

### Models

A member uses the model of its caller unless its file names another [S17]. The documentation suggests Opus for most coding, Sonnet for well-defined work and Haiku for simple helpers [S18]. We found no solid measurement that this saves money for a crew like ours, so we don't split models yet.

### Growth

Instagram stops recommending realistic generated content that is not labeled, and whole profiles that repeat it [S21]. Every content batch gets a label check before the owner sees it.

## Confidence

**Overall: 69/100.** Scores are structured estimates, not statistics, with the weights of the skill's `technical` pack.

| Code | Axis | What it measures |
| --- | --- | --- |
| SQ | Source quality | Authority of the sources |
| EC | Evidence convergence | Independent sources that agree |
| CG | Claim grounding | How directly the text supports the claim |
| CO | Coverage | Scope, time and alternatives |
| VR | Verification rigor | How well we could check it |

| Claim | SQ | EC | CG | CO | VR | Score | Weakest |
| --- | --- | --- | --- | --- | --- | --- | --- |
| C1. Define many members, but wake only those with separate work. | 85 | 75 | 70 | 55 | 85 | **75** | CO |
| C2. Personality should carry tone and not quality. | 85 | 50 | 70 | 45 | 85 | **69** | CO |
| C3. Contracts change first and alone, and a clean merge proves little. | 85 | 70 | 80 | 55 | 85 | **76** | CO |
| C4. A structured backlog outside the chat is needed. | 75 | 60 | 65 | 50 | 80 | **67** | CO |
| C5. One fresh review and a recheck of fixes is a minimum, not proof. | 85 | 65 | 70 | 50 | 85 | **72** | CO |
| C6. Lessons should become checks, and rules should be retired. | 80 | 55 | 60 | 50 | 85 | **67** | CO |
| C7. Splitting models by role is not shown to save money for us. | 75 | 40 | 55 | 40 | 80 | **60** | EC |
| C8. Realistic generated content needs a label check. | 70 | 40 | 85 | 45 | 75 | **64** | EC |

## Conflicts

- **Parallel work:** [S3] shows large gains and [S1] small ones. The first used long tasks that divide well, the second random ones.
- **Personality:** [S7] finds a loss on facts, [S8] a gain on code. We use neither as a reason for quality.
- **A second model for reviews:** it finds more in [S10] and does harm in [S11], where its suggestions changed the code.

## Unverified

- No study tested a crew like ours: all Claude, cloud threads, and an owner who does not code. Every step from the evidence to our case is our judgment.
- Most papers are preprints. Several numbers come from summaries on the abstract page.
- A helper read these, and the lead did not open them again: reports of single developers who ran many agents for weeks, one test in which cheap helpers raised the total cost by 16% to 40%, and Indonesian and Chinese posts that recommend starting with two to five agents. They agree with the direction here and are not used as proof.
- We found no independent results for an AI content crew. The view counts in success stories are self-reported.
- Kaskus, Hacker News and several Chinese forums were not searched for this question.

## References

- [S1] [When are parallel subagents effective for coding?](https://arxiv.org/html/2611.33893v1), T0, accessed 2026-12-24
- [S2] [Towards a science of scaling agent systems](https://arxiv.org/abs/2512.08296), T0, accessed 2026-12-24
- [S3] [Effective strategies for asynchronous software engineering agents](https://arxiv.org/abs/2603.21489), T0, accessed 2026-12-24
- [S4] [Passes alone, fails together](https://arxiv.org/html/2609.25396), T0, accessed 2026-12-24
- [S5] [AI agent pull requests on GitHub](https://arxiv.org/abs/2607.04697), T0, accessed 2026-12-24
- [S6] [The specification gap](https://arxiv.org/abs/2603.24284), T0, accessed 2026-12-24
- [S7] [Expert personas improve alignment but damage accuracy](https://arxiv.org/html/2603.18507), T0, accessed 2026-12-24
- [S8] [Personality-guided code generation](https://arxiv.org/html/2411.00006v2), T0, accessed 2026-12-24
- [S9] [More rounds, more noise](https://arxiv.org/html/2603.16244v1), T0, accessed 2026-12-24
- [S10] [When does a second model help?](https://arxiv.org/abs/2610.01471), T0, accessed 2026-12-24
- [S11] [Cross-model code review](https://arxiv.org/abs/2607.21656), T0, accessed 2026-12-24
- [S12] [Before the pull request: mining multi-agent coordination](https://arxiv.org/html/2606.19616), T0, accessed 2026-12-24
- [S13] [Evaluating AGENTS.md](https://arxiv.org/abs/2602.11988), T0, accessed 2026-12-24
- [S14] [Lessons outlive their failures](https://arxiv.org/html/2610.32578v1), T0, accessed 2026-12-24
- [S15] [Effective harnesses for long-running agents](https://www.anthropic.com/engineering/effective-harnesses-for-long-running-agents), T1, accessed 2026-12-24
- [S16] [Let Claude coordinate ongoing work with Projects](https://code.claude.com/docs/en/claude-projects.md), T0, accessed 2026-12-24
- [S17] [Create custom subagents](https://code.claude.com/docs/en/sub-agents.md), T0, accessed 2026-12-24
- [S18] [Manage costs](https://code.claude.com/docs/en/costs.md), T0, accessed 2026-12-24
- [S19] [How Claude remembers your project](https://code.claude.com/docs/en/memory.md), T0, accessed 2026-12-24
- [S20] [Cross-session messaging](https://code.claude.com/docs/en/cross-session-messaging.md), T0, accessed 2026-12-24
- [S21] [Instagram and undisclosed realistic AI content](https://techcrunch.com/2026/12/02/instagram-cracks-down-on-undisclosed-realistic-ai-generated-content/), T1, accessed 2026-12-24

## Recommendation

Start with the crew as defined, two issues in progress, and the first retrospective after the first milestone. Measure cost for each accepted change before any change of models.
