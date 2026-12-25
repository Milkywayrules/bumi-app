# Kabumi: what to build, in what order

24 December 2026. A proposal: the [founding decisions](../../decisions/2026-12-24-founding-decisions.md) set the scope, and this fills it in. Evidence and confidence are in the [research brief](deep-research-brief.md). It stays as it was written. [The plan](../../plan/README.md#what-differs-from-the-proposal) says what is built and what was built differently.

Build one engine for "a thing with a next date, a cost and a proof". Then fill it with bills, vehicles and appliances, all in version one. The promise to a household: **nothing at home gets forgotten, and the proof is easy to find.**

## One engine carries all three areas

```mermaid
flowchart LR
  B[Bills] --> E[One item, next date<br/>usual cost, person in charge]
  V[Vehicles] --> E
  A[Appliances] --> E
  E --> R[Remind that person<br/>Telegram, email, browser, app]
  R --> D[Paid or done<br/>real cost and proof are kept]
  D -- "next date: from the due date (bills, taxes, licences)<br/>or from the day it was done (service, cleaning)" --> E
```

Each area then needs only its own templates, words and a few extra fields, such as a plate number or an odometer reading.

## Build order

Bills come first because they repeat monthly, so we learn within weeks whether the loop works. Vehicles, appliances and the CLI can then be built side by side.

```mermaid
flowchart TD
  S1[Stage 1: One bill, end to end] --> S2[Stage 2: Bills and the household]
  S2 --> V[Stage 3: Vehicles]
  S2 --> A[Stage 3: Appliances]
  S2 --> C[Stage 3: CLI]
  V --> S4[Stage 4: AI, browser alerts, tour]
  A --> S4
  C --> S4
  S4 --> S5[Stage 5: Real homes]
  S5 --> S6[Stage 6: Public]
```

| Stage | Finished when |
| --- | --- |
| 1. One bill, end to end | A real electricity bill is reminded, marked paid and has its photo, on staging. Photos sit in private storage behind links that expire. An alarm goes off if the reminder job stops |
| 2. Bills and the household | Two people share a home. One hands a bill to the other. One leaves, one is removed, and the rules below hold. The first household starts using it here |
| 3. Vehicles, appliances, CLI | Before it starts, five households show us their real tax sheets, and we keep no copies. Then every date rule below passes its tests, public holidays included. The CLI follows the same limits as any AI connection: private items and photos are off, and a person confirms deletions in the app |
| 4. AI, browser alerts, tour | An AI can answer "what is due this week?" and add a bill. Deleting still needs a person |
| 5. Real homes | The checks under "Before other families use it" are done first. Then about ten outside households use it for eight weeks |
| 6. Public | What stage 5 taught us is fixed |

## What version one covers

| Area | Ready-made templates | Extra fields |
| --- | --- | --- |
| Bills | Electricity (postpaid and token), water, IPL, internet, BPJS Kesehatan, property tax (PBB), rent, insurance, school fees, helper's pay and THR | Customer number, usual amount, how to pay |
| Vehicles | Yearly tax, five-yearly STNK and plate, driving licence (SIM), service, oil, fuel, insurance | Plate, province, odometer |
| Appliances | AC cleaning, fridge, gas cylinder, water filter, water heater, water tank, pump, gas hose, septic tank, warranty | Brand, purchase date, room |

BPJS, PBB, SIM, rent, school fees, helper's pay and warranties are not named in the founding decisions. They fit the same engine, so they should cost little.

Two items have no due date. For **electricity tokens** and **gas cylinders**, Kabumi logs each purchase and estimates when the next one is needed.

## Due dates in Indonesia

The official date, the reminder date and the paid date are three separate things. Mixing them is the easiest way to get this wrong.

| Situation | What really happens | What Kabumi does |
| --- | --- | --- |
| Vehicle tax paid early or late | The tax period is [12 months counted from registration](https://jdih.kemenkeu.go.id/download/06195e1e-c66b-4254-b3b0-877cfa443aa3/35TAHUN2023PP.pdf). No rule we read says outright that a late payment keeps the date | Keeps the yearly date, then asks the user to check it against the new tax sheet |
| How early vehicle tax can be paid | Differs by province: [six months in West Java](https://jdih.jabarprov.go.id/page/eksekusi_download/32/2025pg00320003.pdf), [three in West Kalimantan](https://pasal.id/en/peraturan/pergub/pergub-prov-kalimantan-barat-no-41-tahun-2024) | Stores the window per province and shows "you can pay from". Some deadlines come early: West Kalimantan wants payment one day before the period ends |
| Vehicle tax paid late | [1% a month, 24 months at most](https://jdih.kemenkeu.go.id/download/06195e1e-c66b-4254-b3b0-877cfa443aa3/35TAHUN2023PP.pdf) | Shows an estimate, labelled as one |
| Five-yearly STNK and plate | Valid [five years from issue](https://peraturan.go.id/files/bn476-2021.pdf). Data can be deleted two years after that, [after three warnings](https://cnnindonesia.com/otomotif/20261130093222-579-1433075/bahaya-membiarkan-stnk-mati-tak-diurus-2-tahun) | Separate item with a list of papers to prepare |
| Driving licence | [One day late means applying for a new one](https://oto.detik.com/berita/d-8554640/sim-mati-telat-sehari-harus-bikin-baru-ini-aturannya) | Hard deadline, first reminder 90 days ahead |
| Electricity | Due [on the 20th](https://www.hukumonline.com/klinik/a/sanksi-telat-bayar-listrik-pln-lt69fa4ce9ac3fb/), then a fee, and the meter may be sealed | Fixed day |
| BPJS Kesehatan | Due [on the 10th](https://finansial.bisnis.com/read/20260423/215/1968683/ini-rincian-iuran-bpjs-kesehatan-terbaru-2026). Cover stops [on the 1st of the next month](https://peraturan.go.id/files/perpres-no-59-tahun-2024.pdf) | Two dates: due, and consequence |
| Internet | IndiHome is due [on the 20th or the 10th](https://www.telkomsel.com/indihome/infoperiodetagihan), by billing cycle, and blocked a day later | Asks for the cycle |
| Due date on a holiday | [Bandung water](https://peraturan.bpk.go.id/Download/206622/SLN%20PERWAL%2026%20TAHUN%202022.pdf) moves it later, and so do West Java and West Kalimantan for vehicle tax. A [Tangerang operator](https://aetratangerang.co.id/wp-content/uploads/2020/07/Informasi-Pelanggan.pdf) wants payment earlier | Always reminds before the holiday |
| IPL | No national date found. Apartment fees are [set in a residents' meeting](https://pasal.id/peraturan/permen/permenpkp-no-4-tahun-2025) | User enters the date from the invoice |
| Property tax | Set locally each year, and it can move: Semarang Regency went from [30 September to 31 October 2026](https://news.ddtc.co.id/berita/daerah/1823102/ringankan-beban-wp-jatuh-tempo-pbb-p2-diperpanjang-sampai-31-oktober) | Moves one year only, keeps the rule |
| Due on the 31st | The calendar standard [skips short months](https://icalendar.org/iCalendar-RFC-5545/3-3-10-recurrence-rule.html) | Uses the last day of a short month, then returns to the 31st |
| Two unpaid months | Two months unpaid can mean disconnection for [Bandung water](https://peraturan.bpk.go.id/Download/206622/SLN%20PERWAL%2026%20TAHUN%202022.pdf) | Two separate bills, never merged |
| Amount changed | Tax, water and electricity vary | Usual amount and paid amount are both kept |

Two repeat rules cover the rest. **Bills, taxes and licences** count from the due date. **Service and cleaning** count from the day the work was done. Vehicles also use kilometres, whichever comes first: a Honda BeAT needs service [every 4,000 km or 4 months](https://dayaauto.co.id/wp-content/uploads/2022/01/BeAT.pdf), and Toyota advises [10,000 km or 6 months](https://auto2000.co.id/berita-dan-tips/jangka-waktu-servis-mobil-tips). For AC cleaning, start at 3 months, or [2 months in dusty areas](https://www.midea.com/id/blog/2026/jadwal-service-ac).

Provincial rules, discounts and fees can change every year. They live in dated data with a source link, not in code.

## Reminders

| Item | Default reminders |
| --- | --- |
| Monthly bill | 7 days before, 1 day before, on the day |
| Vehicle tax, PBB | 30, 7 and 1 days before |
| Five-yearly STNK, SIM | 90, 30, 14 and 3 days before |
| Service and cleaning | 7 days before, then weekly until done or snoozed |
| Any other late item | After 1 day, then weekly, up to four times |

These timings are our choice. The best trial we found, on Australian credit cards, sent messages [at least seven days ahead](https://www.pmc.gov.au/sites/default/files/2025-06/credit-cards-final-report.pdf): texts raised card repayments by 28%, and email had no measurable effect. Telegram is the closest thing we have to a text, so **Telegram should lead** and email should back it up. Each channel must also work alone, because a chat app can be blocked.

- Each person gets one morning summary, at an hour they choose.
- Messages name the bill and the day, not the amount. For a private item they only say "something is due, open Kabumi". Telegram links to one person's own chat, never a group.
- After a server outage, people get one catch-up summary instead of a pile of old messages.

## How a family shares the work

Every item has **one person in charge** and, if wanted, a backup. Reminders go to that person, so nobody at home has to nag. This is our design judgement: a study of 50 UK adults describes [one person ending up as the keeper of everything](https://orca.cardiff.ac.uk/id/eprint/185455/1/chi26c-sub3668-cam-i16.pdf), but we found no trial proving a cure.

- **"Saya urus"** (I'll handle it), **paid** and **proof attached** are separate steps. Proof is optional.
- Handing over an item also hands over its customer number, how to pay and the last receipt.
- No scores, rankings or "who is late" lists. People [get defensive](https://www.technologyreview.com/2022/05/10/1051954/chore-apps/amp/) when an app points at them.
- We do not guess roles. In a survey of 1,000 urban households, [71.7% of women and 60.8% of men](https://data.goodstats.id/statistic/34-perempuan-sering-kewalahan-urus-rumah-tangga-bagaimana-dengan-laki-laki-pzpdf) said they manage most daily spending decisions.
- An item can say who it is for, such as a child, a grandparent or a helper. That is a short label and never a profile.

**Private items:** everything is shared by default, but anyone can add an item as "Hanya saya" (only me). See [the decision](../../decisions/2026-12-24-private-items.md).

## When someone leaves

Household records stay with the household. Private items go with the person. The waiting times are proposals.

| What happens | Rule |
| --- | --- |
| A member leaves | No approval needed. They can download what they could see. Shared tasks they had go back to "needs someone". Access to this household ends at once: open sessions, AI and CLI connections, Telegram, browser alerts and invitations they sent |
| The owner removes a member | Access ends at once, exactly as above. That person gets a neutral notice, and for 30 days can sign in to download a copy frozen at the moment of removal |
| The only owner wants to leave | First pass ownership on, or schedule deletion |
| The only owner disappears or dies | A claim can start only after the owner has been inactive for 60 days, and only by a member of at least 90 days. A successor named by the owner then waits 14 days, anyone else 30. The owner is told several times on every channel. Anything the owner does while signed in, on any device or channel, counts as active and cancels the claim, and it cannot be repeated for 90 days. For 30 days after a claim the old owner can take the household back, and nobody can remove them or delete it. Private items stay closed |
| A couple separates | Either person can copy the shared history into a new household. Neither can erase the other's |
| The household is deleted | 30 days read-only. Every adult is told and can download. Private items move to their own person's space and are never listed to the owner |
| A vehicle is sold | Archived, reminders stop. Later: the buyer can get a service history with dates, kilometres and work done, and nothing else |

[1Password](https://support.1password.com/add-remove-family-members/) gives removed members 30 days to move their items, and [Bitwarden](https://bitwarden.com/help/delete-your-account.md) stops the only owner from deleting their account. We follow both. Australia's online safety regulator warns that [notifications can alert an abuser](https://esafety.gov.au/industry/safety-by-design/industry-guides/safety-by-design-guide-to-preventing-coercive-control-facilitated-by-technology/part-4-practical-measures-to-address-coercive-control). So downloads are not announced to the household. They need a fresh sign-in code and show up in that person's own security list. Kabumi never collects location.

## Keep developing

1. **Indonesian date and fee rules**, province by province. This needs yearly care.
2. **Reminders that never fail silently.**
3. **Fast entry:** templates first, then reading a bill photo, always confirmed by a person. In one study, [57.1% of the reasons for quitting money tracking](https://pmc.ncbi.nlm.nih.gov/articles/PMC5428074) were the effort of collecting data.
4. **AI access** through MCP and the CLI, with private items and document photos switched off by default. An AI connection can never change who sees an item, manage people, claim ownership or start a download. Text inside items and photos is data, never an instruction.
5. **Cost insight**, such as what a motorbike costs per year.

## Leave out

| Left out | Why |
| --- | --- |
| Paying bills, bank connections | Kabumi never moves money, and bank links break and add risk |
| Full budgeting, debts, investments | A different product with strong rivals |
| Shopping lists, food stock, recipes, family chat | Constant upkeep, and it hides the promise |
| Points, streaks, leaderboards | Turns help into blame |
| Location, KTP photos | Too sensitive for what they add |
| Tools for estate managers | They serve the biller, not the home |
| Automatic lookups on government sites | Fragile, and terms must be checked first |

## First minutes and the tour

Start with "What do you want to remember first?", a template and a date. The first success is one real reminder, before inviting anyone.

Keep the highlight tour short and optional. In one test, people who read a tutorial [did no better](https://www.nngroup.com/articles/mobile-tutorials/) than those who skipped it. Vendor data shows [74% finishing four steps but 16% finishing seven or more](https://www.chameleon.io/blog/mastering-product-tours). So: four steps, started by a click, with Back, Skip and replay from Help, ending on "add your first bill".

## Getting in, and inviting others

| What | Stage |
| --- | --- |
| Invite a second person by link or QR code. Only the owner creates it. It works once, expires after a few days, can be cancelled, and the owner approves who joins before that person sees anything | 2 |
| A card to share on WhatsApp. It shows the item name and the date, and nothing else. Private items cannot be put on a card. It also reaches family members without Telegram | 2 |
| A vehicle tax page without login. It uses the same rules, shows the date and an estimated late fee from what the visitor types. The sum happens in the browser. It never asks for a plate or a name, and nothing typed reaches the address, logs or statistics | 3 |
| An "open in your browser" hint on that page and at sign-in, because browsers inside other apps can get in the way | 3 |

## Before other families use it

The new data protection rule, PP 33/2026, [takes effect on 16 January 2027](https://www.pwc.com/id/en/pwc-publications/services-publications/digital-publications/government-regulation-33-2026-personal-data-protection.html). It [exempts people handling data for their own household](https://siplawfirm.id/id/publikasi/pp-33-2026-pelindungan-data-pribadi-kewajiban-korporasi). Hosting other families is probably not covered by that, so a lawyer should confirm. These are conditions for stage 5:

- [ ] Separate consent for document photos and for Telegram
- [ ] Self-service download and "delete my data now"
- [ ] Accounts for adults only
- [ ] A lawyer's answer on hosting other families, a privacy notice, and terms of use
- [ ] A plan for incidents, including how we tell people
- [ ] A tested restore from an off-server backup

## What we are not sure about

- **Demand is unproven.** Forgetting is a real reason for late vehicle tax: [39.8% in a survey of 200 people](https://eprints2.undip.ac.id/40970/3/S_AP_Auralia%20Zahra%20Dhia1.pdf) in Semarang Regency. But villagers in one report named [money, distance and paperwork](https://mojok.co/liputan/harian/orang-desa-ogah-bayar-pajak-motor-perpanjang-stnk-di-samsat/), which a reminder cannot fix.
- **Telegram leaves people out.** It reaches [52.0% of internet users aged 16 and over, against 92.7% for WhatsApp](https://datareportal.com/reports/digital-2027-indonesia). We found no split by age. In November 2025 the government also named it among the [apps it could block](https://inet.detik.com/law-and-policy/d-8219016/konten-negatif-tak-turun-whatsapp-telegram-discord-bisa-diblokir).
- **No first-person posts** from Kaskus, Reddit, X, Threads, TikTok, Instagram or Facebook could be read. Talking to five households would fill that gap.
- **Legal texts were read as extracted text**, some from copies. Users should always trust the date on their own bill.
