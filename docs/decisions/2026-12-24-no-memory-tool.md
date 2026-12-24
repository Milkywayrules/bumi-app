# The repository is our memory, without a memory tool

- Status: accepted
- Decided by: captain

Decisions, lessons, skills, tests and checks in this repository hold what the crew knows. We install no memory tool.

```mermaid
flowchart LR
  M[Something happens] --> D[Decision file]
  M --> L[Lesson file]
  L --> T[Test, check or skill]
  D & L & T --> R[(Pushed repository)]
  R --> N[Next session starts:<br/>AGENTS.md, scripts/list.sh]
```

## Why

- Our containers are temporary, so only pushed files or an outside service survive.
- Project threads load a repository's instructions, rules, skills and agents, and leave out its hooks and MCP servers, which most memory tools need.
- codebase-memory-mcp and Graphify mainly map code, and we have none yet. Both can also hold reasons for decisions: the first keeps a decision record beside its own index, outside the repository, and the second reads reasons from comments. Neither stops a mistake from coming back.
- A lesson in a pull request can be reviewed, tested, traced and deleted. That is the learning loop. A separate database hides those steps.

The comparison is in [the research](../research/crew-tools/deep-research-brief.md).

## What we rejected

codebase-memory-mcp, Graphify, Serena, beads, basic-memory, claude-mem and mem0, each for the reasons in the comparison. We don't rely on Claude's built-in memory either. Where it is on, it is a convenience, and the repository wins when the two differ.

## What would make us reopen this

- Finding code becomes slow or expensive. Then codebase-memory-mcp's command line gets a trial on ten real tasks, with and without it.
- Decisions and lessons can no longer be found with a one-line list and a search.
