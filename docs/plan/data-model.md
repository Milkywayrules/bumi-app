# Data model

[The migrations](../../apps/server/src/db/migrations) are the source, and CI runs [their checks](../../apps/server/test/walls.sql) on PostgreSQL 18. This page explains the ideas behind them. A migration that is merged never changes, so a correction is a new file.

```mermaid
erDiagram
  person ||--o{ membership : "belongs to"
  household ||--|{ membership : has
  household ||--o{ thing : has
  thing ||--o{ schedule : "comes back as"
  schedule ||--o{ occurrence : "has dates"
  occurrence ||--o{ entry : "is paid by"
  thing ||--o{ entry : "has a logbook"
  thing |o--o{ file : "is proven by"
  entry |o--o{ file : "is proven by"
  household ||--o{ event : remembers
  person ||--o{ ai_connection : allows
  household ||--o{ ai_connection : "is opened to"
  ai_connection ||--o{ deletion_request : asks
  person ||--o{ channel : "is reached by"
  person ||--o{ delivery : receives
  delivery ||--|{ delivery_item : covers
  occurrence ||--o{ delivery_item : "is named in"
```

| Table | Example |
| --- | --- |
| `thing` | "Motor Beat", with plate and province in `details`. An appliance has its brand, its room and the day it was bought there |
| `schedule` | "Pajak tahunan", every year, counted from 14 May 2026 |
| `occurrence` | 14 May 2027, open, taken by Bagas |
| `entry` | Paid Rp 312.000 on 20 April 2027 |

An amount that somebody paid lives only in `entry`. A schedule holds the usual amount, a date holds what this bill asks for.

## Private things

The rules are in [the decision](../decisions/2026-12-24-private-items.md). This is how we build them: "Hanya saya" is a household of one, the **personal space**. It is made when somebody first needs it, nobody can be invited, and the page shows it together with the shared home.

So the wall between households also protects private things. Totals, history, downloads and AI connections of the shared home cannot reveal them, because they are not there. When the person leaves, their private things stay with them.

- **Private to shared:** the page asks what goes along. *Everything* moves the thing with its payments, notes, proofs and history. *A fresh start* makes a shared copy and archives the private one. The copy has the name and schedules. Payments, notes, proofs, history, the `note`, the details such as plate, brand and room, and whom it is for stay behind, and the page lists the private one under "Arsip". The page shows what others will see, and says that sharing cannot be undone. Before *everything* is shared, it offers to erase what is in the bin under it, so that nobody else finds it. When somebody paid, took it back and erased the payment, the history still says that the bill was closed and opened again, without an amount.
- **Every copy** (fresh start, private copy, copy of a home) starts at the date that is open in the original, with the same `due_on`, `due_km`, `guess_on`, `moved_to`, `needs_date` and `billed_idr`. It also takes along the last closed day, so the planner adds nothing before it. A schedule without an open date is not copied, so a paid bill never opens again. Things in the bin are not copied. The last closed day comes along as a skipped date, so the home sees no payment. For upkeep it is the day of the work, because such a schedule counts from that day, and its rule names that day too. A bill that is paid in part asks for the full amount in the copy. The page says so before a fresh start, and that a private copy leaves out the payments.
- **Copy of a home:** anybody who lives there makes a new home of their own from the things they choose, also while the old one is closing. The note, the details and whom a thing is for come along, because they could read them already. Payments, proofs, history, who takes care of it and what is in the bin or archived stay behind. The complete records are in the [download](#going-away). The old home learns nothing about it, and from then on neither home can reach what the other has.
- **History of a shared thing:** the home reads that somebody shared it. What happened before can be read there and not undone. In the personal space it is gone.
- **Shared to private:** never, because others may have seen it. The page offers a private copy, and the shared thing stays.
- A message outside the app about a private thing only says that something is due, without its name.
- The connection of a shared home never sees private things. A person can make a separate connection for their own personal space, and the page asks for that explicitly.
- When a shared home closes, private things are not affected.

## Who is at home

- An invitation works once and lasts 7 days. The person then waits, sees nothing, and an owner approves by name.
- An owner cannot remove or demote another owner, only step back. A home always has an owner. One exception: somebody who took over more than 30 days ago can remove an owner who has been silent for 60 days.
- **An owner who is gone.** After 60 days without any activity, somebody who has been a member for 90 days can claim ownership. The named successor waits 14 days, others 30. Every member is told at once, and the owner again each week on every channel. Any activity of the owner on the page, in Telegram or with the CLI ends the claim, and the same person cannot try again for 90 days. That also counts for whoever stops their own claim, or was second to somebody else.
- A finished claim adds an owner and removes nobody. For 30 days the old owner can take the home back. Until then nobody can remove them, name another owner, empty the bin, close the home, choose another successor or claim it again.

## Dates

Within one rule, every date is computed from the anchor, never from the date before: `anchor + n × interval`, cut to the last day of a short month. So the 31st becomes 28 February and then 31 March. The page uses the same code, and not every phone knows `Temporal` yet. So the engine counts in plain day numbers, and its tests compare it with `Temporal` in Node.

| Mode | Next date | For |
| --- | --- | --- |
| `once` | None | A contract that ends |
| `fixed` | Next n, however late the payment | Bills, yearly tax |
| `from_completion` | Counted from the day it was done. With `every_km`, whichever comes first | Oil, AC cleaning |
| `from_document` | We ask for the date on the new paper, and it becomes the anchor | Driving licence, plate |
| `estimated` | Last purchase plus the usual gap between purchases | Electricity token, gas |

What "done" does to the schedule, in the same transaction:

| Mode | Anchor | Rule version | Next date |
| --- | --- | --- | --- |
| `once` | Stays | Stays | None |
| `fixed` | Stays | Stays | `seq` + 1. Usually it exists already |
| `from_completion` | The day it was done, and the kilometres then | + 1 | `seq` 1. With `every_km`, the odometer is required |
| `from_document` | The new date from the paper | + 1 | `seq` 0. Without the new date: an open one with `needs_date`, which reminds every week |
| `estimated` | The day of purchase, and the gap worked out again from the last five, the first time with the one that somebody named at the start, at least 1 day and at most 730. That one does not count after a skip, or when it is later than the purchase or a year or more before it | + 1 | `seq` 1 |

Skipping does the same, but counts `from_completion` from the date that was due and takes the first result after today. Skipping an `estimated` date counts from the day of the skip. It is not a purchase, so the gap stays. **Undo** depends on the mode:

- `once` and `fixed`: the date opens again and the payment goes to the bin. If somebody changed a finished `once` and the planner added a new date, that one becomes `replaced`.
- The others: the next date becomes `replaced`, the schedule gets its old anchor, kilometres and gap back and a new rule version, and the date that opens again gets that version with `seq` 0.

"Done" always gives the next date, even when the work was done early and that date is before the one just closed. Apart from that, the planner never adds a date on or before the latest open or closed one of the same schedule.


- **Three dates, never mixed:** the official date (`due_on`), the day we remind, and the day it was done (`settled_on`).
- **Moving one date** sets `moved_to`. The next year returns to the rule.
- **Changing the rule** raises `rule_version`. Open dates in the future become `replaced`, and new ones are planned. Closed dates and late ones stay, so an older bill that is still open does not vanish. Only a late `estimated` date changes too, because it was a guess and nobody owes anything. A date that is paid in part stays too, because its money would be out of sight. `once` and `from_document` have one open date, and it moves to the new day itself, so nobody pays the same bill twice. When the new rule has a date on the same day as a replaced one, it takes over what people said about it: moved, snoozed, the amount and "Saya urus". The mode never changes, and the database refuses it.
- **How far ahead:** `fixed` has open dates for the next 60 days, and always the next one. `from_completion`, `from_document` and `estimated` have exactly one open date. Done or skip makes the next one, so work that was done late leaves no old dates behind. The page computes later ones for the calendar without storing them.
- **One bad schedule** never stops the others: the worker catches its error, reports it and goes on.
- **Late kilometres:** a new odometer reading can make a date due. We work out the probable day from the last readings, store it in `guess_on`, remind by it and call it an estimate. Every command that changes a home ends with this. A guess is no change by a person: it raises no version and stands in no history. One that moves by three days or less stays, so that fuel every few days does not bring the same reminder again. A copy keeps the guess until it has a reading of its own.

### Templates

A template is data in the contract with `source`, `checkedOn` and `validFrom`: the interval, reminder days, a second date with its consequence (BPJS: due on the 10th, cover stops on the 1st), how early one can pay in each province, and what a holiday does. National holidays are a dated list too, so "the next working day" is looked up and never just Monday. When a source says nothing, the template asks for the date on the bill.

The picture of a thing is stored nowhere. The page picks it by the name of the template or the kind, from the pack that the person chose in `person_setting.icon_pack`: `3d` or `sticker`.

The logo that a person chose stands in `person_setting.logo`, and nobody else sees it, because a roof or an extra can say where somebody comes from or what they believe. An extra for an event has its last day beside it, and after that day it counts no more and is cleared away.

### Cases the date engine must pass

The product team keeps [the list with real Indonesian dates](../research/household-features/deep-research-brief.md#tests-to-write-before-the-date-engine). All of them pass before stage 1 ends, except the ones for vehicles. These come on top:

| Case | Expected |
| --- | --- |
| Oil every 2,000 km or 3 months | Whichever comes first |
| Service done without an odometer reading, on a rule with kilometres | Refused, with a clear reason |
| Licence renewed, new date not given | Stays on the list as "needs a date" |
| Every 2 weeks from completion, done two weeks late | One open date, counted from the day it was done |
| A date moves after its reminders went out | Reminded again for the new day |
| "Done" is undone, then done again, for each mode | The same next date, once |
| The rule changes while a date is late | The late one stays, the future ones change. A late estimate changes too |
| A person moves the phone from Jakarta to Makassar | One summary that day, not two and not none |

## Reminders

**One message for each person, channel and day.** It covers all homes of that person and leaves at the hour they chose, in their own time zone.

```mermaid
stateDiagram-v2
  [*] --> waiting: something to say today
  waiting --> sending: a worker takes it for 2 minutes
  sending --> sent: provider accepted
  sending --> retry: provider said not now
  retry --> sending: after a pause
  sending --> failed: address is gone, or 5 tries
  sending --> unknown: the worker died
  unknown --> sending: with a key always, without one once
  waiting --> cancelled: all done, or left the home
```

1. **Plan.** For each open date, list its reminder days as real dates, from `moved_to`, else the earlier of `due_on` and `guess_on`, plus the end of a snooze, and with `then_weekly` every week after that. Take the days up to today that no `sent` message covered. Several missed days become one line. Because the real day is stored, a date that moves is reminded again. So is one that a changed rule has replaced, once.
   - Leave out: things in the bin or archived, deleted schedules, homes that are closing, snoozed dates, people who muted the home.
   - First cancel summaries of earlier days that never left. So a server that was down for two days causes one message.
2. **Take.** `for update skip locked` gives each message to one worker. The unique key (person, channel, day) stops a second one.
3. **Write the text now** and store it in `payload`. Read again what the person may see. Paid, snoozed or left since then means it is not in the message. Nothing left means nothing is sent.
4. **Send outside the transaction**, then store the result. A repeat sends the stored text, because the provider refuses the same key with other words. On another day, or when the person has left one of the homes in it, it is cancelled instead. Empty `payload` once it is sent.

The email company refuses nothing twice: an address or a text that it does not accept is not tried again. A message that cannot be written waits 5 minutes, so that it does not hold back the others. A day without news gets a row that is `cancelled`, so the worker looks only once.

Notices, such as "somebody claims this home", and test messages use the same table without waiting for the morning. They hold a code and values, and never a sentence. The same news leaves the app once a day at most, by email within a minute, and only when it is still true at that moment: nobody reads that somebody wants to join after that person was let in. Inside the app it becomes unread again each time. A test goes out once a minute at most.

Who gets it: the person in charge. Two days before the date the backup too, if nobody said "Saya urus". Without a person in charge, everybody at home who has not muted it. Somebody who left or muted the home counts as nobody here, so a bill never goes silent because of them.

| Channel | Repeating is safe because | Details |
| --- | --- | --- |
| In the app | It is a row in the database | The source of truth. Works when all others fail |
| Email | The provider ignores a repeated key for 24 hours. With plain SMTP there is no key, so we repeat once at most | One-click unsubscribe. Codes and reminders use 60% of `MAIL_PER_DAY` each at most, news 10%, and news that a home closes and what an owner hears of a claim another 10% each, so none can take all of it. What does not fit waits for the next day. The provider reports bounces, and they switch the channel to `broken` |
| Telegram | It has no such key. What may have arrived is repeated once, and what surely never left is tried again like an email | Private chats only. `403` means `broken`, `429` means wait as long as it says |
| Browser push | The same `Topic` replaces the message | `404` and `410` mean `broken`. The worker takes a browser off the list when its session has ended. Only known push services are called, see [security](security.md#browser-push) |

A message names the thing, what is due and the day. It shows no amount, address, plate or proof, because it can appear on a locked phone.

A broken channel shows a notice in the app, and the message goes to the next working channel. The worker reports to the alarm service only after it has checked that today's messages have left and that nearly all schedules got their dates, so a worker that runs but sends nothing also raises an alarm.

## Going away

| What | Waits | Then |
| --- | --- | --- |
| A thing, schedule, entry or proof in the bin | 30 days. An owner can empty the bin earlier | Files first, then the row and its history |
| A person leaves or is removed | Nothing | Access, AI connections and messages stop in the same transaction. A copy, frozen at that moment, waits as a download for 30 days, see below |
| A household | 30 days, read-only, and everybody is told, also by email. An owner can open it again until then. At once only if nobody else was at home in the last 30 days | Nobody sees it from that moment. The worker erases everything, after all downloads are made |
| The extra on a logo | Two days after its event | Cleared, so that it says nothing about somebody's belief for longer |
| What a program asked to delete | 7 days after its 30 minutes are over | The worker deletes the request, with the reason that the program wrote |
| An account | Nothing | Everything stops at once, see below. An owner first passes the home on or closes it. A home where nobody else lives goes along |

Rules for the worker that erases:

- The stored file goes first, then its row, then the thing. The database refuses another order.
- A refused upload counts as thrown away until the worker clears it after a day. `share_thing` erases such a file instead of taking it along.
- What is erased also leaves `event`, with everything under it. A trigger does this.
- `journal` lists every erasure, leaving, switched-off connection and withdrawn agreement, with ids only. `ops` copies each row to the storage for backups, and the worker erases only after that copy exists. A restore reads the list **from there** and repeats it before the server starts: what was erased goes to the bin as erased, and the worker does the rest. A closed home whose time was over is over again. A leaving counts only if `joined_at` is older than the entry, because the person may have come back. Repeating makes no notices, downloads or new entries.
- Backups end after 35 days, and the privacy text says so.

**A download** is one ZIP with `index.html` for people, `data.json` for programs and the proofs. Everybody at home can ask for one, also while the home is closing, and of their private space too. The worker makes it within a minute or a few and sends it to the storage for proofs while it is made. It waits 30 days, a newer one of the same home takes its place, and opening it asks for a fresh code. What is in the bin is not in it, and neither is anybody who was never let in. A home holds 20,000 entries and 10,000 files at most, so that a copy and the memory of the worker stay small enough. Above 20 MB of text the copy fails and says so. What somebody erases later stays in the copies that others already have.

**Erasing an account**, step by step: `erase_me()` ends the private space and every home where nobody else lives, leaves all other homes, switches off connections and channels, empties the name, sets the request and writes the journal. The command then deletes the user in the sign-in tables with all sessions, so the address is free at once. When the backups know, the worker erases the files and the household of the personal space, and then that person's rows in `export` (with their files), `channel`, `delivery`, `consent` and `telegram_link`, ends any membership that is left or that a command still running had just made, and sets `erased_at`. It also closes a private space of such a person, or a home where nobody lives, that a running command or a restored backup left behind. `person_setting` goes last, because it holds the mark that stops every open page and connection. Each step can run twice.

## Tables of the sign-in library

They live in the schema `auth`, and only the login `app_auth` can open them. The web login cannot read codes, sessions or tokens. `app.person.id` is the same id. The worker may read the id and address of a user, to send email, and may delete a user. The migration that adds these tables also gives `app_backup` the right to read them, or the backup fails.
