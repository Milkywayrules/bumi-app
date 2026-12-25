# Stack, security and hosting: research brief

24 December 2026. Depth: adversarial, with separate researchers who looked for reasons against each choice. Sources: public, in English and Indonesian. The parts that a page could not settle were tried in code.

## Answer

Build Kabumi as one server and one worker on Node 26, with PostgreSQL 18 as the only database, a separate web app, and one contract for web, CLI and AI. The design is in [the plan](../../plan/README.md), the reasons are in [the decisions](../../decisions/README.md). This page holds the evidence.

## Reasoning

### Runtime

Node 26 became the long-term version in October 2026 and is supported until the end of April 2029 [S1]. A team that ran Bun 1.3.14 in production found memory that grew with each outgoing request until its tasks stopped within a day [S2]. Our worker mostly makes outgoing requests. The part that fetches the description of an AI app safely comes ready-made for Node, and other runtimes "must provide the equivalent secure transport" themselves [S3].

### Dates

A large payment company uses the same rule as we do: count from the anchor, and use the last day of a short month [S8]. Our test showed why. Counting from the date before turns the 31st into the 28th for good.

### Walls between households

PostgreSQL can check each row, but owners of a table pass by unless the check is forced, and references between tables always pass [S7]. So our tables force the check, the app never signs in as an owner, and references include the household.

### AI access

The current MCP specification has no sessions, and it marks open client registration as deprecated in favor of metadata documents [S5]. Claude supports that way and needs a return address on any local port for its command line version [S6]. A signed key stays valid after the permission is deleted [S4], so every call looks up the connection.

### Reminders

Resend ignores a repeated key for 24 hours [S9]. Telegram numbers each incoming update so that a repeated one can be ignored [S11], but we found no key against sending twice. A start link can carry up to 64 characters [S12], which fits 32 random bytes. An iPhone allows browser push only for a page on the Home Screen, and only after a tap [S13]. A check of push addresses by pattern has been bypassed in another product [S14], so we compare the parsed host name.

The free email plan allows 100 messages a day [S10]. With one summary for each person and day, that serves about 60 people and leaves room for sign-in codes.

### Versions that are about to change

Hono 4 gets only security fixes until the end of April 2027 [S15]. Drizzle 1 removes the old relational queries [S16]. We avoid both changed parts.

### Law

Not legal advice. The regulation leaves out people who handle data for their own household, counts children's data and personal financial data as specific, asks for the consent of a parent and for checking it, and sets limits of 3 × 24 hours, for example for reporting a leak [S17]. An older ministerial regulation asks private operators to register, with blocking as the sanction [S18]. Whether one person with a free app falls under it is a question for a lawyer.

### What we tried ourselves

| Test | Result |
| --- | --- |
| Dates on Node 26: 31st, 29 February, three Indonesian time zones | As expected |
| The tables in [the first migration](../../../apps/server/src/db/migrations/0001_first.sql) on PostgreSQL 18 | 132 checks pass |
| Two reviewers who had not seen our reasoning attacked it, in several rounds | More than 60 findings. The worst: a member could revive a cancelled claim and take over a home, a list of erasures was lost with the database it was in, and the query library could not add a row. All are fixed or answered in the plan |
| Three workers, 3,000 messages, one worker killed | 2,984 sent, none twice, 16 marked as unknown |
| Permission, household choice, call, renewing, switching off, call refused, with better-auth 1.7.32 and a made-up AI app | As expected, for the new and the previous MCP version |
| CLI key used at the AI address | Refused, as intended |
| Rupiah and dates in Node and Bun | Different by default, the same with zero decimals set |

Not tried: a real AI app, real phones, a live Telegram bot, a real server.

## Confidence

**Overall headline: 71/100**, the plain average. Scores are structured estimates, not statistics. Weights of the technical pack.

| Code | Axis | What it measures |
| --- | --- | --- |
| SQ | Source quality | Authority of the sources |
| EC | Evidence convergence | Independent sources agreeing |
| CG | Claim grounding | How well the text supports the claim |
| CO | Coverage | Scope, place, time |
| VR | Verification rigor | Fetch success, tests, freshness |

| Claim | SQ | EC | CG | CO | VR | Score | Weakest |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Dates counted from the anchor are the right rule for the 31st [S8], own test | 85 | 75 | 92 | 80 | 88 | 84 | EC |
| Row checks in PostgreSQL can carry the wall between households [S7], own test | 95 | 70 | 90 | 75 | 92 | 84 | EC |
| Node is the safer runtime for us than Bun today [S1] [S2] [S3] | 75 | 55 | 75 | 60 | 78 | 68 | EC |
| One OAuth server can serve MCP and CLI, and a switched-off connection stops at once [S4] [S5] [S6], own test | 90 | 65 | 85 | 60 | 80 | 76 | CO |
| A message cannot leave twice except on Telegram after a crash [S9] [S11], own test | 88 | 60 | 80 | 70 | 82 | 76 | EC |
| Browser push works on iPhones only from the Home Screen [S13] | 92 | 50 | 85 | 70 | 75 | 74 | EC |
| The three-day limits and the rules on children apply as described [S17] | 50 | 45 | 85 | 65 | 55 | 59 | EC |
| A person who runs a free public app must register as an operator [S18] | 80 | 30 | 45 | 40 | 45 | 48 | EC |

The last two are legal claims. The method shows those with at least 60, but we don't want to look surer than we are.

## Conflicts

- **Bun or Node.** Bun is faster to start and has more built in. The report against it is about version 1.3.14, and we did not measure a newer one. We chose the longer support and the ready-made safe fetcher.
- **Queue product or own tables.** A queue is well tested. It does not answer which reminder days a message covered, so we would keep our tables as well.
- **Start of the regulation.** Most summaries say 16 January 2027, one catalogue says 15 January. We use the first.

## Unverified

- Articles 169 to 225 of the regulation. We know them only from summaries by law firms.
- The regulation on the government's own site. It could not be reached.
- Whether every plan of every AI app can connect to a server that edits data.
- The size limit of data in a Telegram button. We keep it under 64 bytes.
- Whether Storybook 11 works with TypeScript 7 in our setup.

## References

- [S1] Node.js release schedule. Tier T0. https://github.com/nodejs/Release/blob/main/schedule.json (accessed 2026-12-24)
- [S2] Autumn, "Eliminating memory leaks". Tier T2. https://useautumn.com/blog/eliminating-memory-leaks (accessed 2026-12-24)
- [S3] better-auth documentation, client ID metadata documents. Tier T0. https://better-auth.com/docs/plugins/cimd (accessed 2026-12-24)
- [S4] better-auth documentation, tokens. Tier T0. https://better-auth.com/docs/plugins/oauth-provider/tokens (accessed 2026-12-24)
- [S5] Model Context Protocol, key changes 2026-07-28. Tier T0. https://modelcontextprotocol.io/specification/2026-07-28/changelog.md (accessed 2026-12-24)
- [S6] Claude documentation, authentication for connectors. Tier T0. https://claude.com/docs/connectors/building/authentication (accessed 2026-12-24)
- [S7] PostgreSQL 18 documentation, row security policies. Tier T0. https://www.postgresql.org/docs/18/ddl-rowsecurity.html (accessed 2026-12-24)
- [S8] Stripe documentation, billing cycle. Tier T0. https://docs.stripe.com/billing/subscriptions/billing-cycle (accessed 2026-12-24)
- [S9] Resend documentation, idempotency keys. Tier T0. https://resend.com/docs/dashboard/emails/idempotency-keys (accessed 2026-12-24)
- [S10] Resend pricing. Tier T0. https://resend.com/pricing (accessed 2026-12-24)
- [S11] Telegram Bot API. Tier T0. https://core.telegram.org/bots/api (accessed 2026-12-24)
- [S12] Telegram bot features. Tier T0. https://core.telegram.org/bots/features (accessed 2026-12-24)
- [S13] WebKit, web push for web apps on iOS and iPadOS. Tier T0. https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/ (accessed 2026-12-24)
- [S14] VulnCheck, bypass of an allow-list for push addresses. Tier T1. https://www.vulncheck.com/advisories/ntfy-before-2.38.3-ssrf-via-web-push-endpoint-allow-list-bypass (accessed 2026-12-24)
- [S15] Hono 5.0.0 release notes (mirror). Tier T1. https://newreleases.io/project/github/honojs/hono/release/v5.0.0 (accessed 2026-12-24)
- [S16] Drizzle documentation, changes from v0 to v1. Tier T0. https://orm.drizzle.team/docs/v0-v1-changes (accessed 2026-12-24)
- [S17] Government Regulation 33/2026, unofficial copy. Tier T2. https://pemerintahdigital.id/assets/resources/PP33_2026-PeraturanPelaksanaanUU27_2022_PerlindunganDataPribadi.pdf (accessed 2026-12-24)
- [S18] Ministerial Regulation 5/2020 on private electronic system operators. Tier T0. https://peraturan.bpk.go.id/Download/197017/Nomor%205%20Tahun%202020.pdf (accessed 2026-12-24)

## Recommendation

Start with an empty app on staging, because the parts between the servers are the ones we could not try. Connect one real AI app before building any tool. Ask a lawyer before strangers sign up.
