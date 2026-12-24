# A check that finds nothing must prove that it looked

- Status: covered by [check-secrets.sh](../../scripts/check-secrets.sh)
- Seen: 1

## What happened

Our secret scan reported "no leaks found" when Git had failed and it had read nothing. The first repair then stopped honest changes that only deleted files, and the repair of that repair skipped text in older encodings. Reviewers found all three, one after the other.

## Why

The scanner answers success for an empty input. Each fix was tested only with its own case.

## What prevents it

The script asks Git for the commits first and fails when Git complains. For any new check, test four cases before the review: something bad, something good, nothing at all, and a broken input. Keep them as tests, so that the next fix runs against them too.
