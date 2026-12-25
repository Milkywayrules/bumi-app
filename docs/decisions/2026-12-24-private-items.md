# A household shares everything, except items marked "only me"

- Status: accepted
- Decided by: captain

New items are visible to everyone in the household. Any member can add an item as "Hanya saya" (only me). Then:

- nobody else can open it, and that includes the owner of the household
- other people never learn that it exists, not from totals, search, reminders, the history or an export
- it has no backup person, and reminders outside the app only say that something is due in Kabumi
- an AI connection sees it only when its own person made that connection and allowed private items, and it can never change who sees an item
- it goes with its person when they leave or when the household is deleted

A shared item stays shared, because others may already have seen it. Any member can make a private copy of it, and the shared one stays. Only the person a private item belongs to can share it, and Kabumi asks whether earlier history goes along.

Whoever runs the server can still reach the data. Kabumi says so instead of promising more.

This narrows one default in the [founding decisions](2026-12-24-founding-decisions.md), where everyone sees everything.

## Why

- A household holds things that are not for everyone: a personal loan, savings, a surprise.
- Safety guidance warns that notifications can alert an abusive partner. We think full visibility carries a similar risk. The source is in the [research brief](../research/household-features/deep-research-brief.md#people).
- Access rules are cheap to add before there is data, and risky to change afterwards.

## What we rejected

- **Everyone sees everything.** It is simpler, and totals always add up, but personal bills would stay out of Kabumi.
- **Letting the owner open private items.** Then they are not private from the person who may matter most.

## What would make us reopen this

Households that never use it, or that keep getting confused by totals.
