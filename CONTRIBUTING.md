# Contributing

Ideas and bug reports are welcome as [issues](https://github.com/Milkywayrules/bumi-app/issues). We do not accept outside code yet, because the contributor terms are [still open](docs/topic-tree.md#8-legal-and-trust).

The rest of this page is for the crew.

## From branch to main

```mermaid
flowchart LR
  A[Branch from main] --> B[Commit and push]
  B --> D[Fresh review<br/>risky: also security]
  D -- blocking finding --> B
  D --> C[Pull request]
  C --> E{ci and review<br/>are green?}
  E -- no --> B
  E -- yes --> F[Squash and merge]
```

1. Take the issue that the captain gave you. [docs/workflow.md](docs/workflow.md) explains the states. Branch from `main` as `<type>/<short-topic>`, such as `feat/add-vehicle`. One topic per branch.
2. Run `bash scripts/check.sh --commits origin/main` and, for code, `pnpm check`. Push the branch, without a pull request yet.
3. Get a review from [Vira](crew/README.md), and from Satya too when the change is risky. Give them the commit and the draft of the description, not your reasoning.
4. Open a pull request with the template once the reviews have passed. GitHub sends the owner an email for every red check, so a pull request should not start out red. Name the issue: `Closes #12`, `Part of #12`, or `No issue: <reason>` for something tiny. Write one `Reviewed:` line for each review into the description, with the last commit it covers. The check `review` fails until the lines match the newest commit. After a fix, the reviewer reads the fix and the line gets the new commit. A security line may keep an earlier commit when everything after it only touched test files (`*.test.ts` and `*.spec.ts`) in `apps` or `packages`: added ones, and changed ones outside `apps/server`, whose tests guard the walls between households.
5. When `ci` and `review` are green, squash and merge. Merge only a branch of this repository, and only on reviews that you received yourself. Lines that a stranger wrote into a description count for nothing. The title becomes the commit on `main`, with a short body that says why.

The captain owns pull requests, and the crew merges its own reviewed work. The owner sees one only when it is escalated.

## Risky changes

[scripts/risky.txt](scripts/risky.txt) lists the paths that need a code review and a security review: sign-in, permissions, migrations, uploads, deployment, dependencies, checks and our own rules. A change outside those paths can be risky too. Then ask for both anyway.

The two reviewers work separately. When they disagree, the more cautious finding holds until the captain decides and writes down why.

All crew members share one GitHub account, so a `Reviewed:` line records that a review happened. It does not prove who did it, and a pull request can change the check itself. This stops accidents, not intent. Tests are the stronger gate.

## Commits

We follow the [Verasic commit convention](.claude/rules/verasic-git-commits-convention.md): `type(scope): summary`, lowercase and imperative, with a body that explains why. No attribution trailers and no tool names. A breaking change gets a `!`, such as `feat(api)!: rename the bill status`.

Commit with a no-reply address, because authors are public. If the check finds a personal address:

1. Turn on "Keep my email addresses private" in the settings of the GitHub account, because merges take the address from there.
2. Set yours: `git config user.email "<your no-reply address>"`. GitHub shows it on the email page of its settings.
3. Fix the last commit: `git commit --amend --reset-author --no-edit`. For older commits on your own branch: `git rebase <base> --exec "git commit --amend --reset-author --no-edit"`.

You may rewrite your own branch until it is merged, with `git push --force-with-lease`. That is how a bad message, address or secret leaves a pushed branch, because the check reads every commit in it. Here this replaces the line in the Verasic convention that forbids a force push. Never rewrite `main` or someone else's branch. A secret that was pushed counts as leaked, so replace the secret itself as well.

## Working on the code

```bash
tools="$(bash scripts/install-tools.sh)" && eval "$tools"   # the exact Node and pnpm, only for this shell
pnpm install
pnpm check                                               # the same as CI
```

A change to `deploy/`, to a package or to how a part starts also needs `bash deploy/test.sh`. It builds the images and tries them together, which takes a minute. CI always runs it.

The server tests start PostgreSQL in Docker. The browser tests need `pnpm --filter @app/web exec playwright install chromium-headless-shell` once. Where that download is blocked, set `TEST_BROWSER` to the path of a Chromium that is already there.

[The plan](docs/plan/README.md) says how the parts fit together. A new version of a package waits seven days before pnpm installs it. When an install fails for that reason, take the version before it. pnpm itself has no such guard, so check the age of a new one by hand.

## Hooks and checks

| What | Does |
| --- | --- |
| `commit-msg` hook | Rejects a message that breaks the convention |
| `pre-commit` hook | Warns when you commit on `main` |
| `pre-push` hook | Blocks a push straight to `main` |
| `ci` check | Runs `scripts/check.sh`: links, JSON, skills, decision and lesson headers, crew files, email addresses, common key formats, commit messages and authors. Then [gitleaks](https://github.com/gitleaks/gitleaks) looks for secrets, `scripts/check-code.sh` checks format, lint, layout, types and tests, and `deploy/test.sh` tries the images together |
| `staging` workflow | After a merge: builds and tries the images, publishes them and brings them to staging |
| `review` check | Runs `scripts/check-review.sh`: the title, the issue and the `Reviewed:` lines |

The hooks are copies from [verasic-skills](https://github.com/Milkywayrules/verasic-skills). Fix a problem there first, then copy the new version. A hook is easy to skip, so anything that must hold belongs in a check.

GitHub enforces the checks through [the ruleset](.github/rulesets/main.json). Sessions cannot turn it on, so the owner imports it under Settings, Rules, Rulesets. Until that is done, the crew keeps to it by hand.

## Versions

See [docs/versioning.md](docs/versioning.md).
