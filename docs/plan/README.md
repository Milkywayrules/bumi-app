# Technical plan

How Kabumi is built, for the people who build it. The [product proposal](../research/household-features/product-proposal.md) says what and why. This plan says how, and in which order.

| Read | For |
| --- | --- |
| This page | Parts, stack, layout, build order, tests, risks |
| [contract.md](contract.md) | The agreement between server, web, CLI and AI |
| [data-model.md](data-model.md) | Tables, dates, reminders, erasing |
| [The first tables](../../apps/server/src/db/migrations/0001_first.sql) and [their checks](../../apps/server/test/walls.sql) | The tables themselves, and the checks that run in CI on PostgreSQL 18 |
| [security.md](security.md) | Who might attack, sign-in, AI access, privacy |
| [hosting.md](hosting.md) | Staging, production, backups, alarms |

The reasons are in [the decisions](../decisions/README.md), the evidence in [the research](../research/stack-security-hosting/deep-research-brief.md).

## The parts

```mermaid
flowchart LR
  P[Person] --> W[Web app]
  W -->|/api| S
  C[CLI] -->|/api| S
  X[AI app] -->|/mcp| S
  T[Telegram] -->|button| S
  S[Server] --> D[(PostgreSQL)]
  K[Worker] --> D
  K --> M[Email, Telegram,<br/>browser push]
  S <-->|photos and PDFs| F[(File storage)]
  K -->|erase| F
  O[Ops] -->|encrypted backup| B[(Backup storage)]
  O --> D
  S & K & O -.->|sign of life| H[Alarm service]
```

- **Web app:** static files. It knows the server only through the contract.
- **Server:** every request, from every door, ends in the same command. A command checks access, changes data and returns codes, never sentences.
- **Worker:** the same code with another start file. Every 30 seconds it plans dates, sends reminders and erases what has expired. Every step can run twice without harm.
- **No Redis, no queue product, no second database.** PostgreSQL does it all.

## Stack

| Part | Choice |
| --- | --- |
| Runtime | Node 26 LTS, running TypeScript directly |
| Packages | pnpm 12 |
| Server | Hono 4 with `@hono/zod-openapi`, Zod 4 |
| Database | PostgreSQL 18, Drizzle 0.45 with `pg` |
| Sign-in and OAuth | better-auth 1.7 with its `oauth-provider` plugin, and the parts of `cimd` that read and check the address of an AI app |
| Web | React 19, Vite 8, TanStack Router, Tailwind CSS 4, shadcn/ui on Base UI |
| Client | [One small file by hand](../decisions/2026-12-24-client-by-hand.md), with the types of the contract |
| Texts | use-intl, in Indonesian and English |
| AI | `@modelcontextprotocol/server` 2 |
| CLI | commander |
| Tests | Vitest, Playwright with axe, Storybook 11 as the playground |
| Format and lint | oxfmt, oxlint |

Exact versions belong in the lockfile. A new version must be 7 days old before we install it, except for a security fix, which gets a named exception. Install scripts stay off.

Four rules that keep this stack safe:

1. Drizzle only for `select`, `insert` and `update` with named columns. Its relational query API changes in version 1, so we don't use it. Roles, walls and triggers are plain SQL.
2. Hono 4 gets only security fixes until the end of April 2027. Move to version 5 in February or March. Until then, no `app.mount()` and no signed cookies from Hono.
3. Transactions run in `read committed`, the default of PostgreSQL. The guard for the last owner depends on it.
4. Only syntax that Node can strip: no enums, no parameter properties, no path aliases.

## Layout

```text
apps/server      api.ts, worker.ts, ops.ts, and src/{commands,access,sign-in,mcp,reminders,db}
apps/web         the web app, its service worker and manifest
packages/contract   schemas, error codes, limits, date engine, templates, brand.ts
packages/messages   every sentence, in both languages, and format.ts
packages/ui         components with their stories
packages/cli        the command line tool
deploy           one Dockerfile, a compose file for every environment, and a test of it all
```

`packages/contract` imports nothing from the others, and `apps/web` never imports from `apps/server`. `scripts/check-layout.mjs` checks this and says what each part may import.

**The code knows the name in one place,** `packages/contract/src/brand.ts` (product name, short name, name of the command, support address). Packages are called `@app/…`, and tables, roles, buckets, scopes and settings have neutral names. A check fails when the name appears anywhere else in `apps` or `packages`. The services in `deploy/` carry it too, see [the decision](../decisions/2026-12-25-the-name-is-kabumi.md).

## Build order

It follows the stages of the product proposal. Each stage ends on staging, where the first household can use it.

```mermaid
flowchart TD
  S0[0. An empty app, live on staging] --> S1[1. One bill, end to end]
  S1 --> S2[2. Bills and the household]
  S2 --> A[3a. Vehicles]
  S2 --> B[3b. Appliances]
  S2 --> C[3c. OAuth and CLI]
  A & B & C --> D1[4a. MCP and deletion requests]
  A & B & C --> D2[4b. Browser push]
  A & B & C --> D3[4c. Tour and example home]
  A & B & C --> D4[4d. Going separate ways]
  D1 & D2 & D3 & D4 --> S5[5. Real homes]
  S5 --> S6[6. Public]
```

Stages 0 and 1 have one builder on the core. Contract, tables and sign-in change together there, and two people would only wait for each other. A second person can work on `packages/ui` from the start. From stage 3, each lane is its own builder.

| Stage | Build | Done when |
| --- | --- | --- |
| **0. Empty app** | Layout, `compose` for local work, images, `/api/health`, first migration, checks in CI, alarm for each part | A merge reaches staging by itself. A stopped worker raises an alarm. The schema checks run in CI |
| **1. One bill** | Sign-in by code, household, contract for things, schedules, dates and entries, date engine, electricity template, worker, reminders in the app and by email, proof as a photo | A real electricity bill is reminded, paid and has its photo. The worker is killed in the middle of sending, and nobody gets two emails |
| **2. Household** | Invite by link and QR code with approval by the owner, person in charge and backup, "Saya urus", partial payment, moving one date, "Hanya saya", history and undo, leaving with a download, closing a home, ownership claims, deleting an account, Telegram with buttons, a WhatsApp card without amounts, all bill templates | Two people share a home, one hands a bill to the other, one leaves, and the rules hold. A backup is restored in a test |
| **3a. Vehicles** | Odometer, fuel, kilometres or months, tax windows per province as dated data, public page for vehicle tax | All vehicle cases in the test list pass |
| **3b. Appliances** | Templates, warranty, estimated run-out for token and gas | All appliance cases pass |
| **3c. OAuth and CLI** | Authorization server, choosing a household, connections page, CLI | The CLI can do nothing that its person cannot. Switching a connection off works on the next call |
| **4a. MCP** | About 14 tools, deletion requests | Two AI apps connect. A hostile note inside a bill changes nothing without a person |
| **4b. Push** | Service worker, permission after the first reminder, test button | Works on a real Android phone and on an iPhone Home Screen |
| **4c. Tour** | Four steps, example home | Keyboard only, and with reduced motion |
| **4d. Going separate ways** | A copy of the shared home into a new one | Two people split, and neither can erase what the other has |
| **5. Real homes** | The [gate before outside families](security.md#gate-before-outside-families), then fixes | About ten homes for eight weeks |
| **6. Public** | [Gate before public sign-up](security.md#gate-before-public-sign-up), production | The owner approves the launch |

## Tests

| Layer | What | Where |
| --- | --- | --- |
| Dates | The list in [data-model.md](data-model.md#cases-the-date-engine-must-pass), plus random rules checked against each other | Vitest, no database |
| Walls | `apps/server/test/walls.sql`, then each command as owner, member, stranger, AI, someone waiting for approval and someone who left. A real Drizzle insert into each table | Vitest with a real PostgreSQL |
| Reminders | A clock we move, a provider that times out, a worker killed at each step, a server that sleeps for two days | Vitest with a real PostgreSQL |
| Contract | The server's answers match the OpenAPI file. A changed file needs a commit | CI |
| Web | Main paths with keyboard only, axe in light and dark, 360 and 1280 px | Playwright with the real server, see `apps/server/test/serve.ts` |
| Components | Each story, with axe | Storybook with Vitest |
| Whole setup | Images, migration, backup, restore, a broken part raises its alarm | `deploy/test.sh`, for every pull request |

All of them use one made-up home, the household of Sari and Bagas, from one file. No test uses a real person's data.

A new table fails CI until it has walls, a history trigger or a written reason, a place in the erase order and a place in the download.

## Accessibility and speed of the base

WCAG 2.2 AA is the target. The design rules for focus, contrast and motion apply. The base adds:

- `<html lang>` follows the language of the person, and the page title changes with each route.
- After a route change, focus goes to the main heading. Errors are linked to their field and read out.
- Dialogs, menus and lists come from Base UI. Nobody writes their own.
- Forms work without a pointer, and no meaning depends on color.
- Budget: 170 kB of compressed script for the first page, and usable within 3 seconds on a mid-range phone with slow 4G. CI measures the size.

## What we don't know yet

| Risk | What we do about it |
| --- | --- |
| Real AI apps may differ from our test client | We follow what each app writes about itself, and test with the client of the protocol, in its newest version and the one before. Each real app connects on staging as soon as that is there |
| Browser push on iPhones needs the Home Screen | Telegram and email come first. Push is an extra |
| Telegram could be blocked in Indonesia, or a person may not use it | In-app and email must work alone |
| A free email plan has a daily limit | One summary for each person and day, and capacity kept free for sign-in codes. An alarm at 70% |
| better-auth had many security reports in 2026, all fixed | None of its own paths are open. Security updates within a day |
| Drizzle 1 changes its API | We use the part that stays. A monthly trial upgrade |
| Tax rules change each year | Dated data with a source, checked every January |
