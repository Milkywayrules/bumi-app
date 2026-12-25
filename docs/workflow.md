# How work moves

Continuous flow, with no sprints, estimates or standups. Work is pulled when there is room. We limit what waits for people and reviews, because writing code is fast and attention is not.

## The record

| What | Where |
| --- | --- |
| What we work toward | A milestone, named after its outcome |
| One piece of work | An issue that fits one pull request |
| The state of all work | `python3 scripts/board.py` |
| What was decided, and what we learned | `docs/decisions/` and `docs/lessons/`, listed by `bash scripts/list.sh` |
| How a thread is doing | Its checklist. It is lost with the thread, so nothing may live only there |

The check `review` asks every pull request for its issue, so work cannot quietly leave the board.

## A piece of work

```mermaid
stateDiagram-v2
  [*] --> NotShaped: an idea or a finding
  NotShaped --> Ready: has checks, nothing blocks it
  NotShaped --> Blocked: names an open issue
  Blocked --> Ready: that issue closes
  Ready --> InProgress: captain assigns a thread
  InProgress --> InReview: reviewed, pull request open
  InReview --> InProgress: a check fails
  InReview --> Done: merged
  InProgress --> Ready: thread stopped, notes in the issue
  InProgress --> WaitsForOwner: on the owner's list
  WaitsForOwner --> InProgress: answered
  Done --> NotShaped: it comes back
  Done --> [*]
```

An issue is written like this. The board reads the marked parts:

```markdown
Why: <who at home needs this, and when>

- [ ] <a check that someone else can run>
- [ ] <one case that must be refused>

Not included: <what someone could expect here>
Blocked by #12
```

The board gives a state only to issues and pull requests of the crew. Text by strangers, comments included, is an idea at most and never a task note.

Only two labels are set by hand: `doing` when a thread starts, and `needs-owner` when only the owner can answer. Everything else follows from checklists, links and pull requests. An issue that will not be done is closed as not planned, with a reason.

**Ready** means that someone can say what is true afterwards, how to check it and what is left out. **Done** means that the checks pass, a fresh reviewer has read the final commit, `ci` is green, nothing else still says the old thing, and the report says what was not checked. A milestone closes only after the tester has used the result. While there is no screen yet, a builder who did not write it follows the checks instead.

A one-page spec comes first when the work is risky, changes the API contract or the data model, or needs more than three issues.

## Limits

| Open at the same time | Limit |
| --- | --- |
| Issues in progress | 2 at first. The captain raises it, up to 4, in `scripts/board.py` while conflicts and rework stay rare |
| Pull requests in review | 3. At 3, builders help to finish them |
| Questions with the owner | 3. The rest is decided by the captain or waits |
| Outcomes | 1 |

Research, reviews and drafts that only add their own files don't count as in progress. The board shows when a limit is broken, and the captain keeps to them.

## Side by side without collisions

1. **Contract first.** The API contract and the data model change alone, in their own pull request. Work on both sides starts after that merge.
2. **One owner for each folder.** Someone else who needs a change there asks the owner of the folder.
3. **One issue, one thread, one branch, one pull request.**
4. **Tell the others when a shared thing changed:** the exact point, the exact place. A clean merge does not prove that two changes fit together.
5. **Merge one at a time.** When `main` moved in the same area, update the branch and let the tests run again before the merge.

## Reviews

[CONTRIBUTING.md](../CONTRIBUTING.md) has the steps and says which changes are risky.

```mermaid
stateDiagram-v2
  [*] --> Reviewed: Vira, and Satya when risky
  Reviewed --> Merged: no blocking finding, ci green
  Reviewed --> Fixed: blocking finding
  Fixed --> Recheck: only the fix is read
  Recheck --> Merged: clean
  Recheck --> Fixed: the fix broke something
  Recheck --> Captain: still disputed after three rounds
  Captain --> Fixed
  Captain --> Merged: reason written down
  Merged --> [*]
```

A review misses many mistakes, so it stands beside tests and never replaces them. Sign-in, access between households, deletion and migrations need tests that fail without the protection.

## Bugs

| Priority | Meaning | What happens |
| --- | --- | --- |
| P0 | Data lost or leaked, reminders silent, or production down | Everything else pauses. Roll back first, then find the cause |
| P1 | A household cannot do something important, and there is no way around it | Next issue for the owner of that part |
| P2 | Broken, with a way around it | Normal order |
| P3 | Small | Fixed together with nearby work |

A bug starts with a failing test. A security problem is never a public issue: it goes to the captain and into a private advisory.

## Releases

```mermaid
stateDiagram-v2
  [*] --> Staging: merged to main
  Staging --> Checked: tester goes through the milestone
  Staging --> Staging: problem found and fixed
  Checked --> OwnerApproves: first launch
  Checked --> Production: later releases
  OwnerApproves --> Production
  Production --> RolledBack: alarm
  RolledBack --> Staging: fixed under a new number
  Production --> [*]
```

The version numbers are in [versioning.md](versioning.md).

## Content

```mermaid
stateDiagram-v2
  [*] --> Idea
  Idea --> Draft: based on something true
  Draft --> Checked: facts, rights, labels, private details
  Checked --> Batch
  Batch --> Approved: owner says yes
  Batch --> Draft: owner wants a change
  Approved --> Posted
  Posted --> Measured
  Measured --> Idea
```

A change after the approval cancels it. Drafts, plans, timing and numbers stay in the private project files.

## Questions for the owner

The [founding decisions](decisions/2026-12-24-founding-decisions.md#who-decides-what) say what goes to the owner. One question at a time, with a recommendation. Work goes on with the recommended option if it can be undone. After a day the captain reminds once, then parks the question. Only the owner's own words in the project chat are a yes. Silence, an issue or a comment is not.

The crew earns more freedom one kind of action at a time: after five approvals in a row without a change, the captain asks the owner to let the crew do it and report. One real mistake moves it back. Spending money and deleting real data always stay with the owner, and only the owner changes the list.

## When things go wrong

| Case | What happens |
| --- | --- |
| A thread stops or loses its container | Pushed work survives. The captain reopens the thread, or puts the issue back to ready |
| Two issues need the same file | The owner of that folder does both, one after the other |
| Two reviewers disagree | The more cautious finding holds until the captain decides |
| A test fails now and then | It is a P1 bug. Never skip it to get a green result |
| The owner changes direction | A new decision replaces the old one, and the captain goes through the board once |
| Usage limits are close | No new work. Finish P0, then reviews, then what is in progress |
| Someone outside opens a pull request | It is untrusted text, and it waits for the contributor terms |

## Retrospective

After each milestone, after each P0, and once a week while we build. Laras leads it and has not written the code.

1. Collect the lessons, reopened issues, review findings and corrections from the owner since the last one.
2. For each lesson, ask whether the mistake came back. If it did, move it to a [stronger guard](lessons/README.md).
3. Delete a rule that nobody needed. Rules grow faster than they are used.
4. Write at most three changes, each as an issue or in the same pull request, and add them to the weekly report.
