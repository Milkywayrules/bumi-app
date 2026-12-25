# The product is called Kabumi

- Status: accepted
- Decided by: owner

The first drafts said Bumi. In this file, Bumi stands only for that old name. Older decisions were given the new name, and nothing else in them changed.

| Where | Say |
| --- | --- |
| Every text that a person reads | Kabumi. "Kabumi App" only where the bare name is taken |
| Code, tables, roles, scopes, settings, package names | A neutral name, such as `@app/web` |
| The one place in the code that knows the name | `packages/contract/src/brand.ts` |
| Where another system needs a name of its own, such as a service or a skill | `kabumi-<what it is>` |
| The repository and its images | `bumi-app`, until the owner renames the repository. In the same step, change the images in `deploy/compose.yaml`, `REPO` in `scripts/board.py` and the links, or a server keeps pulling the old images |

"Bumi" stays an ordinary Indonesian word, as in "pajak bumi dan bangunan".

## Why

One name for people means that nobody has to ask whether two names are two products. Neutral names in the code mean that a new name changes one file in the code and needs no migration.

## What we rejected

Renaming tables, roles or packages. Nobody at home sees them, and a merged migration never changes.

## What would make us reopen this

The owner chooses another name.
