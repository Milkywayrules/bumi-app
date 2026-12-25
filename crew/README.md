# The crew

A member is one role plus one or more personalities. The role holds everything that affects quality. The personality is at most three lines about tone.

```mermaid
flowchart TB
  O([Owner]) <--> C[Captain<br/>routes work, decides, reports]
  C --> P & B & S & W & G
  subgraph P[Product]
    Laras[Laras<br/>product and research]
  end
  subgraph B[Build]
    Raka[Raka<br/>data, API, reminders, server,<br/>CLI, MCP, Telegram]
    Dinda[Dinda<br/>web app]
  end
  subgraph S[Studio]
    Ayu[Ayu<br/>design, accessibility]
    Anya[Anya<br/>words]
  end
  subgraph W[Growth]
    Galih[Galih<br/>growth lead]
    Tia[Tia<br/>social, viral content]
    Reno[Reno<br/>content studio]
    Mira[Mira<br/>community, user content]
  end
  subgraph G[Guard]
    Vira[Vira<br/>code review]
    Satya[Satya<br/>security review]
    Nilam[Nilam<br/>tests the real app]
  end
  classDef helper stroke-width:3px
  class Laras,Vira,Satya,Nilam helper
```

The four with a thick line have `"helper": true` in `roster.json`, so every thread can call them by name. The others are roles that a thread takes on itself, because nobody needed them as helpers. Reno starts when the first batch of content is planned, and Mira when a household outside the owner's uses Kabumi.

## Two ways to work

| Use | When | Can they talk to each other? |
| --- | --- | --- |
| **A thread** that takes a role | The work has its own branch or lasts longer than one answer | Yes, directly, in both directions |
| **A helper** inside a thread, called by name | You need fresh eyes, or several reads side by side | No. The lead passes things on |

Members in different threads message each other directly for three reasons: a shared contract changes, one is blocked by the other, or only the other knows the answer. The message carries the exact point and place, because the other side has none of your context. A message is never the owner's approval.

## Changing a member

1. Edit `roster.json`, `roles/`, `personalities/` or `shared.md`. Another personality is one word in the roster.
2. Run `node scripts/build-crew.mjs`. It writes `.claude/agents/`, which nobody edits by hand.
3. Open a pull request. It is risky, because these files steer every other change.

`scripts/check.sh` fails when a built file does not match its parts. A running session keeps the crew it started with.

Members use the model and effort of the thread that calls them. A role can set `model` and `effort` in its header, once a measurement shows that it pays. Reviewers and testers have no editing tools, but they do have a shell, so "never edit" is a rule and not a lock.

The reasons are in [the decision](../docs/decisions/2026-12-25-only-used-members-stay-callable.md).
