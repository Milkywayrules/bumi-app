# Tools for the crew: memory and reverse engineering

Do we need an open source memory tool for the crew, or a reverse engineering tool to study other products? Researched on 24 December 2026 with the `verasic-deep-research` skill at standard depth, by one helper for each question. No tool was installed or run. The legal part is not legal advice.

## Answer

- **Memory tool: no.** Files, tests and skills in the repository hold what we learn. See [the decision](../../decisions/2026-12-24-no-memory-tool.md).
- **Reverse engineering tool: no.** We study other products as customers do. See [the decision](../../decisions/2026-12-24-no-reverse-engineering-tool.md).

## Reasoning

### Memory: what our sessions allow

Project threads load a repository's instructions, rules, skills and agents. They do not run its hooks or load its MCP servers [S1]. Git pushes from the cloud accept branches only [S2], which is a problem for tools that sync through other references. The built-in `memory` field for crew members does nothing while Claude's own memory is off [S3].

| | codebase-memory-mcp | Graphify | Files, tests and skills |
| --- | --- | --- | --- |
| **What it does** | Builds a map of code and answers questions about it [S4] | Builds a map of code, documents and pictures [S6] | Hold decisions, lessons and checks |
| **Problem it solves for us** | Cheaper code search once the code is large | The same, with documents | Not repeating a mistake or a question |
| **Works in a temporary container** | Its command line could. Its cache is local [S4] | Its command line could. The map can be committed [S6] | Yes |
| **Survives between sessions** | Only what is committed | Only what is committed | Yes, once pushed |
| **License** | MIT [S4] | Apache-2.0 and MIT [S6] | Ours |
| **Privacy** | Says that it collects nothing [S4] | Says the same. Documents and pictures go to the AI assistant [S6] | Reviewed like code |
| **Effort** | Install and index in each container | Install, rebuild and commit | Discipline to write and prune |
| **Evidence** | Its makers report 83% answer quality against 92% for plain exploration, with ten times fewer tokens [S5] | One user counted 60 sessions, about 1,500 reminders and no use of the map [S7] | Instruction files alone don't raise success and cost over 20% more [S8] |

Both tools mainly help to find code. They can hold reasons too: codebase-memory-mcp keeps a decision record with its index [S4], and Graphify turns comments that explain a reason into parts of its map. That record would live outside our reviews, and neither tool stops a mistake from coming back. That is what the learning loop needs, and a test does it best. The last line of the table is a warning for us too: files stay short, and rules move into checks.

### Reverse engineering: what the tool answers

REA connects AI assistants to programs that take software apart [S9]. It needs Node.js and further programs for each kind of target [S10], and its makers say that it is not a sandbox [S11]. It answers "how is this built?". Our questions are what a product does, what it costs, how it feels and what people complain about.

| Method | What it answers | Works here | Effort | Risk |
| --- | --- | --- | --- | --- |
| Public pages, help, changelogs, reviews | Features, prices, complaints | Yes | Very low | Very low |
| Screenshots and videos | Layout and flow | Yes | Very low | Pictures are protected, so notes only |
| Our own account, invented household | The whole experience | Web yes, phone apps no | Low | Terms may forbid competitive use |
| Developer tools on our own session | Speed, live updates | Yes | Low | Terms, and tokens in recordings |
| REA and the tools it coordinates | How it was built | Partly | High | Terms and copyright |

Indonesia's copyright law allows a lawful user one copy or adaptation of a program, for research and development of that program or as a backup. It forbids disabling technological protection [S12]. We read no exception there for studying a competitor's program.

## Confidence

**Overall: 66/100.** Scores are structured estimates, not statistics, with the weights of the skill's `technical` pack.

| Code | Axis | What it measures |
| --- | --- | --- |
| SQ | Source quality | Authority of the sources |
| EC | Evidence convergence | Independent sources that agree |
| CG | Claim grounding | How directly the text supports the claim |
| CO | Coverage | Scope, time and alternatives |
| VR | Verification rigor | How well we could check it |

| Claim | SQ | EC | CG | CO | VR | Score | Weakest |
| --- | --- | --- | --- | --- | --- | --- | --- |
| C1. Repository files fit our sessions, and most memory tools do not. | 90 | 60 | 80 | 65 | 85 | **77** | EC |
| C2. Both memory tools mainly find code, and what they hold on decisions lives outside our reviews. | 75 | 60 | 70 | 60 | 75 | **69** | EC |
| C3. There is no independent evidence yet that a code map would help us. | 55 | 45 | 60 | 45 | 75 | **57** | EC |
| C4. A reverse engineering tool answers a question that we do not have. | 75 | 50 | 65 | 60 | 75 | **66** | EC |
| C5. Copyright law gives no clear permission to decompile a competitor's app. | 90 | 40 | 60 | 50 | 65 | **62** | EC |

## Conflicts

- **Code maps:** the makers show much lower cost [S5], while one user's sessions never used the map [S7]. The answer may change once our code is large.

## Unverified

A helper read these pages, and the lead did not open them again:

- **Other memory tools.** Serena finds and edits code by symbol, and had a serious hole that is fixed. beads tracks tasks and syncs in a way that our cloud Git probably rejects. basic-memory adds search to Markdown notes, and by default keeps them outside the repository. claude-mem depends on hooks. mem0 needs a store of its own and is made for memory inside an app.
- **Other analysis tools.** jadx takes Android apps apart, MobSF checks an app's security, and mitmproxy shows an app's network traffic. MobSF and mitmproxy could test our own app later.
- **Typical terms.** App store terms and several products forbid reverse engineering, and at least one forbids using the product to build a competing one.
- **Newer Indonesian law.** The new criminal code applies since January 2026 and may have replaced parts of the law on electronic systems. A change of the copyright law is planned for 2027.

## References

- [S1] [Let Claude coordinate ongoing work with Projects](https://code.claude.com/docs/en/claude-projects.md), T0, accessed 2026-12-24
- [S2] [Cloud environments](https://code.claude.com/docs/en/cloud-environments.md), T0, accessed 2026-12-24
- [S3] [Create custom subagents](https://code.claude.com/docs/en/sub-agents.md), T0, accessed 2026-12-24
- [S4] [codebase-memory-mcp](https://github.com/DeusData/codebase-memory-mcp), T1, accessed 2026-12-24
- [S5] [Codebase-Memory preprint](https://arxiv.org/html/2603.27277), T1, accessed 2026-12-24
- [S6] [Graphify](https://github.com/Graphify-Labs/graphify), T1, accessed 2026-12-24
- [S7] [I installed a knowledge graph on Claude Code](https://dev.to/rentierdigital/i-installed-a-knowledge-graph-on-claude-code-14-days-later-the-audit-killed-my-enthusiasm-1p1n), T3, accessed 2026-12-24
- [S8] [Evaluating AGENTS.md](https://arxiv.org/abs/2602.11988), T0, accessed 2026-12-24
- [S9] [REA](https://github.com/morluto/rea), T1, accessed 2026-12-24
- [S10] [REA supported targets](https://raw.githubusercontent.com/morluto/rea/main/docs/reference/supported-targets.md), T1, accessed 2026-12-24
- [S11] [REA security notes](https://github.com/morluto/rea/blob/main/SECURITY.md), T1, accessed 2026-12-24
- [S12] [Copyright law of Indonesia, UU 28/2014](https://www.wipo.int/wipolex/en/text/370377), T0, accessed 2026-12-24

## Recommendation

Keep both answers as they are. Try a code map only when searching the code becomes a measured cost, on ten real tasks with and without it. Ask a lawyer before importing data from a product that offers no export.
