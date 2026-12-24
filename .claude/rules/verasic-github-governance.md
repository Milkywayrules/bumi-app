# verasic-github-governance

GitHub repo governance factory — soft hooks + CI bootstrap, plan-gated hard protection.

## When this applies

**Mutating** GitHub operations:

- create repository, change visibility or merge settings
- branch protection or rulesets
- CI / governance bootstrap
- transfer preparation

Read-only `gh` (view, log, status) and ordinary branch, push and PR work do not need it.

## Before mutations

1. Get the user's approval for the change, then hand it to the `verasic-skills:verasic-github-governor` agent and say in the task what the user approved. The agent loads the full spec and `gh` auth.
2. For a repo bootstrap, suggest that the user runs `/verasic-github-governance-init`; it shows a plan first.

## Hard rules

- Default **private + Free** → soft enforcement only (hooks + CI + doctor); no branch protection in UI
- Required CI status check name: **`ci`**
- OpenTofu hard apply only when plan allows and user confirms — **not copied to product repos**
- Never commit tokens

## Verify

The verasic-skills plugin sets `VERASIC_SKILLS_ROOT` in Bash:

```bash
bash "$VERASIC_SKILLS_ROOT/verasic-github-governance/scripts/doctor.sh"
```
