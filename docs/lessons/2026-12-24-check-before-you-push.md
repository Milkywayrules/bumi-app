# A check that only runs on the server is found too late

- Status: covered by [check.sh](../../scripts/check.sh)
- Seen: 1

## What happened

A pull request was reviewed three times and then stopped, because its database queries broke a rule of the layout check. The change needed another review.

## Why

The guide asks for `scripts/check.sh` before a push. The layout check ran only in `scripts/check-code.sh`, which takes minutes, so nobody ran it.

## What prevents it

`scripts/check.sh` runs the layout check too. It takes a second.
