# Topic tree

Everything Kabumi has to decide or build. It starts from the founding brief and adds what the brief did not mention, marked ➕.

```mermaid
mindmap
  root((Kabumi))
    1 Product
      Household and people
      Things with a next date
      Bills
      Vehicles
      Appliances
      Other household matters
      Money and proof
      Reminders
      First minutes
    2 AI access
      CLI
      MCP server
      Limits
    3 Engineering
      Architecture
      Data
      Jobs
      Quality
    4 Infrastructure
      Deployment
      Services
      Continuity
    5 Security and privacy
      Accounts
      Application
      Household data
    6 Design
      System
      Interaction
      Accessibility
      Words
    7 Brand and growth
      Name
      Content
      Launch
    8 Legal and trust
    9 Crew and operations
```

## Labels

| Label | Meaning |
| --- | --- |
| `product` `design` `growth` | A research track covers it now. `growth` results are [private](../AGENTS.md#this-repository-is-public) |
| `settled` | Decided, mostly in the [founding decisions](decisions/2026-12-24-founding-decisions.md), and in the [technical plan](plan/README.md) |
| `open` | Nobody covers it yet, see [open topics](#open-topics-and-when-they-matter) |
| `later` | On purpose not in version one |

A label covers everything below it until another label replaces it. Update the label when a track finishes.

## 1. Product

- **1.1 Household and people** `settled` for the model, `product` for the behavior
  - 1.1.1 One person in several households, and two roles `settled`
  - 1.1.2 Invitations by link or QR code ➕
  - 1.1.3 People without an account: a child, a grandparent, a helper ➕
  - 1.1.4 Leaving: a separation, a flatmate who moves out, an owner who loses their phone or dies ➕
  - 1.1.5 Private things inside a shared household, such as one person's bill ➕ `settled`, see [the decision](decisions/2026-12-24-private-items.md)
  - 1.1.6 Who did what: a history that everyone can read ➕
  - 1.1.7 Several homes: a rented room, a second house, a parent's house ➕
- **1.2 The shared engine** ➕ `settled`
  - 1.2.1 Bills, vehicles and appliances are all "a thing with a next date, a cost and a proof"
  - 1.2.2 Repeating dates: the 31st, leap years, moving one month only, skipping, ending
  - 1.2.3 Repeating by use: every 2,000 km or three months, whichever comes first
  - 1.2.4 Three Indonesian time zones, and people who travel
  - 1.2.5 Assigning a task to a person, and handing it over
  - 1.2.6 Templates, so that nobody starts from an empty form
- **1.3 Bills** `product`
  - 1.3.1 Electricity: postpaid and prepaid token, which has no due date
  - 1.3.2 Water, from the regional company or a well
  - 1.3.3 IPL, and local fees: security, waste, neighbourhood dues ➕
  - 1.3.4 Internet, phone credit, television and other subscriptions ➕
  - 1.3.5 Rent, home loan and other instalments ➕
  - 1.3.6 Property tax (PBB) once a year ➕
  - 1.3.7 Health insurance (BPJS) and other insurance ➕
  - 1.3.8 School fees and helpers' wages, with the holiday allowance ➕
  - 1.3.9 Amounts that change each month, shared bills, late fees ➕
- **1.4 Vehicles** `product`
  - 1.4.1 Several vehicles, each with its own record
  - 1.4.2 Yearly tax, and the five-year plate renewal with its physical check
  - 1.4.3 Fuel, odometer and real consumption
  - 1.4.4 Oil, servicing, tyres, battery, brakes
  - 1.4.5 Papers: registration, ownership book, insurance, driving licences of each person ➕
  - 1.4.6 Emission test, where a city asks for it ➕
  - 1.4.7 Electric vehicles, which need no oil ➕
  - 1.4.8 Selling a vehicle and handing over its history ➕ `later`
- **1.5 Appliances and the house** `product`
  - 1.5.1 Air conditioner cleaning, refrigerator, washing machine, water pump, water heater
  - 1.5.2 Warranty, receipt, manual, serial number ➕
  - 1.5.3 Things that run out: gas bottle, drinking water, water filter ➕
  - 1.5.4 The house itself: roof before the rainy season, septic tank, pests, paint ➕
  - 1.5.5 Repair people: who came, what it cost, would we call them again ➕
- **1.6 Other household matters** ➕ `product`
  - 1.6.1 Documents that expire: identity card, passport, contracts
  - 1.6.2 Shopping list and stock at home
  - 1.6.3 Chores and rotas
  - 1.6.4 Health: vaccinations, medicine, check-ups. Sensitive data, so think before adding
  - 1.6.5 Pets and plants
  - 1.6.6 Family dates, holidays and yearly events such as Lebaran
  - 1.6.7 Emergency sheet: valves, fuse box, numbers to call
- **1.7 Money and proof** `product`
  - 1.7.1 Cost history, by month and by thing
  - 1.7.2 Photo or file of the proof of payment
  - 1.7.3 Who paid, and who owes whom ➕ `open`
  - 1.7.4 Reading a bill from a photo ➕ `later`
  - 1.7.5 Never moving money `settled`
- **1.8 Reminders** `settled`, with timing and tone from `product`
  - 1.8.1 Four channels: in the app, email, browser, Telegram `settled`
  - 1.8.2 When, how often, to whom, quiet hours, one daily summary instead of ten messages ➕
  - 1.8.3 Acting from the reminder: paid, later, not me ➕
  - 1.8.4 Never twice after a retry, never silent when a job dies ➕
  - 1.8.5 "Sent" is not "seen": what happens when nobody reacts ➕
  - 1.8.6 Calendar feed for the phone's own calendar ➕ `open`
- **1.9 First minutes** `design`
  - 1.9.1 Onboarding that ends with one real reminder
  - 1.9.2 Highlight tour: next, back, skip, replay, remembered, by keyboard
  - 1.9.3 Library or our own
  - 1.9.4 Empty states and a sample household ➕
  - 1.9.5 Import from a spreadsheet or notes ➕ `open`
- **1.10 Measures** ➕ `product`
  - 1.10.1 One number that says Kabumi helps, such as things marked done in week four
  - 1.10.2 Measuring without watching people
- **1.11 Mobile app** `settled`: not planned, not ruled out. An installable web app is not a mobile app, and browser reminders on an iPhone need it ➕ `settled`

## 2. AI access

- **2.1 CLI** `settled`: commands, output that a program can read, sign-in, distribution
- **2.2 MCP server** `settled`: remote, for chat apps, with OAuth sign-in ➕
- **2.3 Limits** `settled`
  - 2.3.1 One household per connection, a switch to turn it off, a history
  - 2.3.2 A person confirms every deletion, in the app and not in the chat
  - 2.3.3 Hostile text inside a bill or a note that tries to instruct the AI ➕
- **2.4 AI inside Kabumi** ➕ `open`: typing "paid electricity 450 thousand" in plain words, its cost and its privacy

## 3. Engineering

- **3.1 Architecture** `settled`: stack, repository layout, one API contract for web, CLI and MCP
- **3.2 Data** `settled`
  - 3.2.1 Schema, indexes, migrations that also work with the previous version
  - 3.2.2 Keeping households apart, in the API and again in the database
  - 3.2.3 Rupiah as whole numbers, dates without a time zone where a date is meant ➕
  - 3.2.4 Files: storage, size, type, private links ➕
  - 3.2.5 Export, and deleting for real, backups included ➕
- **3.3 Jobs** ➕ `settled`: a queue, retries, sending exactly once in effect
- **3.4 Offline and weak connections** ➕ `open`
- **3.5 Languages** `settled`: Indonesian and English, text files, plurals, dates and rupiah formats
- **3.6 Quality** `settled`
  - 3.6.1 Tests, above all for dates and permissions
  - 3.6.2 Checks in CI, speed budgets for a mid-range phone ➕
- **3.7 Release tool** ➕ `open`: release-please or Changesets, once there is something to release

## 4. Infrastructure

- **4.1 Deployment** `settled`: Coolify, staging and production by `APP_ENV`, containers, health checks, rollback, memory and processor limits
- **4.2 Services** `settled`: email sender with its records (SPF, DKIM, DMARC), Telegram bot, browser push, file storage, domain ➕
- **4.3 Watching** ➕ `settled`: logs, errors, uptime, and an alarm from outside when reminders stop
- **4.4 Continuity** ➕ `settled`: backups away from the server, a restore that we have tried, a lost server
- **4.5 Cost and abuse** ➕ `open`: limits for free accounts, bots, a warning before a service costs money
- **4.6 Hosting Kabumi yourself** ➕ `open`: one guide, upgrades, without our providers

## 5. Security and privacy

- **5.1 Accounts** `settled`: codes by email, long sessions, signing out everywhere, lost email, Google `later`, passkeys ➕ `later`
- **5.2 Application** `settled`
  - 5.2.1 OWASP Top 10 and ASVS as the checklist
  - 5.2.2 Access checked for every record
  - 5.2.3 Browser defenses: content security policy, cookies, cross-origin rules
  - 5.2.4 Database roles, encryption, secrets
  - 5.2.5 A written threat model, with someone inside the household as one of the attackers ➕
- **5.3 Household data** `settled`
  - 5.3.1 Proof files and papers hold addresses, plates and identity numbers ➕
  - 5.3.2 What a reminder may show on a locked phone ➕
  - 5.3.3 Someone who left stops getting messages at once ➕
- **5.4 Supply chain** ➕ `settled`: lockfiles, pinned actions, who can publish the CLI
- **5.5 Incidents** ➕ `open`: response plan, and telling people in time

## 6. Design

- **6.1 System** `design`: theme options for the owner, light and dark, shadcn/ui with Base UI and Tailwind CSS, component playground
- **6.2 Interaction** `design`: keyboard first, command palette, motion and reduced motion, undo instead of "are you sure" ➕, loading and error states ➕
- **6.3 Accessibility** `design`: WCAG level, screen readers, large text for older people ➕
- **6.4 Words** ➕: [writing skill](../.claude/skills/kabumi-write-like-a-human/SKILL.md) `settled`, one glossary for app, CLI and help `open`
- **6.5 Pictures and sound** ➕ `design`: icons, illustration, sources and licenses
- **6.6 Watching real people use it** ➕ `open`

## 7. Brand and growth

- **7.1 Name** ➕ `growth`: registers, domain, account names
- **7.2 Identity** `design`: logo, icon, share images ➕
- **7.3 Content** `growth`: channels, viral ideas, real user content, a content studio, a weekly batch for approval
- **7.4 Launch** ➕ `growth`: landing page, where and when, being found by search and by AI assistants
- **7.5 Community** ➕ `open`: feedback, public roadmap, changelog
- **7.6 Help pages** ➕ `open`: getting started, CLI and MCP reference

## 8. Legal and trust

- **8.1 License** `settled`: AGPL-3.0. Contributor terms, before the first outside pull request ➕ `open`
- **8.2 Indonesia's personal data law (UU PDP)** and its new regulation: consent, children, breach notice, data abroad ➕ `open`
- **8.3 Privacy policy and terms**, in words people understand ➕ `open`
- **8.4 Studying other products** `product`: what their terms allow, and nothing copied
- **8.5 Licenses of fonts, icons and packages** ➕ `open`

## 9. Crew and operations

- **9.1 [Crew](../crew/README.md)** `settled`: teams, named members from roles and personalities, talking directly
- **9.2 [Workflow](workflow.md)** `settled`: flow, states, parallel work, complex cases
- **9.3 Learning loop** `settled`: [lessons](lessons/README.md)
- **9.4 Tools** `settled`: [no memory tool](decisions/2026-12-24-no-memory-tool.md), [no reverse engineering tool](decisions/2026-12-24-no-reverse-engineering-tool.md)
- **9.5 Repository** `settled`: [rules](../AGENTS.md), [contributing](../CONTRIBUTING.md), [skills](skills.md), [versioning](versioning.md)
- **9.6 Accounts and keys** ➕ `open`: who holds the domain, email, storage and Telegram bot, and how the owner gets back in

## Open topics and when they matter

| Before | Topics |
| --- | --- |
| **The data model is final** | Who owes whom (1.7.3) |
| **The first household uses it** | Glossary (6.4), watching people (6.6), weak connections (3.4), accounts and keys (9.6) |
| **A second household uses it** | Privacy law (8.2), policy and terms (8.3), incidents (5.5) |
| **Public sign-up** | Cost and abuse (4.5), help pages (7.6), licenses (8.5) |
| **Outside code** | Contributor terms (8.1) |
| **When someone asks** | Calendar feed (1.8.6), import (1.9.5), AI inside Kabumi (2.4), hosting yourself (4.6), community (7.5) |
| **The first release** | Release tool (3.7) |
