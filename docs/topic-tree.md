# Topic tree

Everything Kabumi has to decide or build, in nine branches. It says where each topic stands, and the linked page has the details.

```mermaid
flowchart LR
  K((Kabumi)) --- P[1 Product] & A[2 AI access] & E[3 Engineering] & I[4 Infrastructure] & S[5 Security and privacy]
  K --- D[6 Design] & G[7 Brand and growth] & L[8 Legal and trust] & C[9 Crew and operations]
```

| State | Meaning |
| --- | --- |
| **built** | It works and is tested. Nothing is public yet |
| **part** | Some of it is built. The note says what is missing |
| **open** | Nobody has decided or built it, see [when it matters](#open-topics-and-when-they-matter) |
| **later** | On purpose not in version one |
| **settled** | Decided, and nothing to build |

Change the state in the pull request that changes the topic.

## 1. Product

| Topic | State | Missing, or where to read more |
| --- | --- | --- |
| **1.1 Household and people** | | |
| 1.1.1 Several homes for one person, two roles | built | |
| 1.1.2 Invitations by link or QR code | built | |
| 1.1.3 People without an account: a child, a grandparent, a helper | part | The page cannot say yet whom a thing is for |
| 1.1.4 Leaving, separating, closing a home, an owner who is gone | built | [How it works](plan/data-model.md#who-is-at-home) |
| 1.1.5 Private things | built | [Decision](decisions/2026-12-24-private-items.md) |
| 1.1.6 History, undo and the bin | built | |
| **1.2 The shared engine** | | |
| 1.2.1 A thing with a next date, a cost and a proof | built | |
| 1.2.2 Repeating dates: the 31st, moving one month, skipping, ending | part | An end date cannot be set on the page |
| 1.2.3 Repeating by kilometres or months | built | |
| 1.2.4 Three time zones | built | |
| 1.2.5 One person in charge, and "Saya urus" | built | |
| 1.2.6 Templates, holidays and rules of provinces as dated data | built | Checked every January |
| 1.2.7 Month calendar | built | |
| **1.3 Bills** | | |
| 1.3.1 Electricity, water, IPL, internet, PBB, BPJS, insurance, school, wages, rent | built | |
| 1.3.2 Local fees, phone credit, television, loans | part | Only as "another bill", without a template |
| 1.3.3 Changing amounts and part payment | built | |
| 1.3.4 Late fees, customer numbers | open | |
| **1.4 Vehicles** | | |
| 1.4.1 Several vehicles, tax, five-year renewal, driving licence, insurance | part | Papers to bring, and the physical check |
| 1.4.2 Fuel, odometer, oil and service | part | Real consumption, tyres, battery, brakes |
| 1.4.3 Public page for vehicle tax | built | |
| 1.4.4 Archiving a sold vehicle | part | The page cannot do it yet |
| 1.4.5 Emission test, electric vehicles | open | |
| 1.4.6 Handing over the history to a buyer | later | |
| **1.5 Appliances and the house** | | |
| 1.5.1 AC, refrigerator, water pump, water heater, septic tank | built | |
| 1.5.2 Warranty and receipts | part | Manual, serial number, and a receipt on the thing itself |
| 1.5.3 Gas, token and filter that run out | built | |
| 1.5.4 Roof, pests, paint, and repair people | open | |
| **1.6 Other household matters** | | |
| 1.6.1 Identity card, passport, contracts | open | |
| 1.6.2 Shopping lists and stock | later | [Left out](research/household-features/product-proposal.md#leave-out) |
| 1.6.3 Chores, pets, plants, family dates, emergency sheet | open | |
| 1.6.4 Health: vaccinations, medicine, check-ups | open | Sensitive data. Decide first whether we want it at all |
| **1.7 Money and proof** | | |
| 1.7.1 Costs by month and by thing | part | API, CLI and AI have it, the page does not |
| 1.7.2 Sum to set aside for the next 30 days | built | |
| 1.7.3 Photo or PDF as proof | built | |
| 1.7.4 Who owes whom | open | |
| 1.7.5 Reading a bill from a photo | later | |
| 1.7.6 Never moving money | settled | |
| **1.8 Reminders** | | |
| 1.8.1 In the app, by email, by Telegram with buttons | built | |
| 1.8.2 In the browser | part | Next, stage 4b |
| 1.8.3 One summary a day, never twice, never silent, the backup person | built | [How it works](plan/data-model.md#reminders) |
| 1.8.4 A card to share, without amounts | built | |
| 1.8.5 Calendar feed for the phone | open | |
| **1.9 First minutes** | | |
| 1.9.1 Start that ends with one real reminder, empty states | built | |
| 1.9.2 Short tour and example home | part | Only the component exists, stage 4c |
| 1.9.3 Import from a spreadsheet | open | |
| **1.10 Measures**, without watching people | open | |
| **1.11 Mobile app** | settled | Not planned, not ruled out. An installable web app comes with 1.8.2 |

## 2. AI access

| Topic | State | Missing, or where to read more |
| --- | --- | --- |
| 2.1 Command line tool | part | Publishing it |
| 2.2 MCP server for AI apps | built | Real AI apps connect once staging runs |
| 2.3 Limits: one home, a person confirms deletions, hostile text | built | [Security](plan/security.md#ai-access) |
| 2.4 AI inside Kabumi | open | |

## 3. Engineering

| Topic | State | Missing, or where to read more |
| --- | --- | --- |
| 3.1 Architecture, stack, layout | built | [The plan](plan/README.md) |
| 3.2 Data, walls between homes, files, erasing | built | [Data model](plan/data-model.md) |
| 3.3 Jobs that repeat without harm | built | |
| 3.4 Weak connections and offline | open | |
| 3.5 Indonesian and English | built | |
| 3.6 Tests, checks in CI, speed budget | built | |
| 3.7 Release tool | open | |

## 4. Infrastructure

| Topic | State | Missing, or where to read more |
| --- | --- | --- |
| 4.1 Staging | part | The owner's server, and the records of the domain for [email](plan/hosting.md#from-a-merge-to-a-server) |
| 4.2 Production | open | Stage 6 |
| 4.3 Logs and alarms from outside | built | |
| 4.4 Backups and a tested restore | part | A second provider, files, and a try on the real server |
| 4.5 Cost and abuse | part | Limits for each person are built. [Those for the public](plan/security.md#gate-before-public-sign-up), bots, and a warning before a service costs money |
| 4.6 Hosting Kabumi yourself | open | |

## 5. Security and privacy

| Topic | State | Missing, or where to read more |
| --- | --- | --- |
| 5.1 Accounts: codes, devices, signing out everywhere | part | Changing or losing the email address. Google and passkeys come later |
| 5.2 Application: walls, browser, roles, who might attack | part | The full checklists and [a review from outside](plan/security.md#gate-before-public-sign-up) |
| 5.3 Household data: photos, locked phones, people who left | part | Agreement for photos |
| 5.4 Packages and actions | part | Who can publish the CLI |
| 5.5 Incidents | open | |

## 6. Design

| Topic | State | Missing, or where to read more |
| --- | --- | --- |
| 6.1 System: look, light and dark, playground | built | [Decision](decisions/2026-12-24-look-of-the-app.md) |
| 6.2 Interaction: keyboard, motion, undo | part | Command palette |
| 6.3 Accessibility | part | Large text and a test with a screen reader |
| 6.4 Words | part | [Skill](../.claude/skills/kabumi-write-like-a-human/SKILL.md). One glossary is missing |
| 6.5 Drawings, icons and own logo | built | [Decision](decisions/2026-12-24-own-logo.md) |
| 6.6 Watching real people use it | open | |

## 7. Brand and growth

Plans and results are [private](../AGENTS.md#this-repository-is-public).

| Topic | State | Missing, or where to read more |
| --- | --- | --- |
| 7.1 Name | settled | [Decision](decisions/2026-12-25-the-name-is-kabumi.md) |
| 7.2 Logo, icon, share images | part | Icon and share image of the web page |
| 7.3 Content, and how often a batch goes to the owner | open | [How content moves](workflow.md#content) |
| 7.4 Landing page, launch, being found | open | |
| 7.5 Community, public roadmap, changelog | open | |
| 7.6 Help pages | open | |

## 8. Legal and trust

| Topic | State | Missing, or where to read more |
| --- | --- | --- |
| 8.1 License | settled | AGPL-3.0. Terms for outside code are open |
| 8.2 Indonesia's personal data law | open | [Our reading](plan/security.md#privacy) |
| 8.3 Privacy text and terms | open | |
| 8.4 Studying other products | settled | [Decision](decisions/2026-12-24-no-reverse-engineering-tool.md) |
| 8.5 Licenses of fonts, icons and packages | open | |

## 9. Crew and operations

| Topic | State | Missing, or where to read more |
| --- | --- | --- |
| 9.1 Crew, workflow, lessons, skills | settled | [Crew](../crew/README.md), [workflow](workflow.md), [lessons](lessons/README.md), [skills](skills.md) |
| 9.2 Accounts and keys, and how the owner gets back in | open | |

## Open topics and when they matter

| Before | Topics |
| --- | --- |
| **The first household uses it** | Accounts and keys (9.2), glossary (6.4), watching people (6.6), weak connections (3.4) |
| **A second household uses it** | Privacy law (8.2), privacy text (8.3), incidents (5.5), changing the email address (5.1) |
| **Public sign-up** | Production (4.2), cost and abuse (4.5), help pages (7.6), licenses (8.5), landing page (7.4) |
| **Outside code** | Contributor terms (8.1) |
| **The first release** | Release tool (3.7) |
| **When someone asks** | Everything else that is open |
