# The contract

`packages/contract` holds the schemas in Zod. The server builds its OpenAPI file from them, the web app [takes only their types](../decisions/2026-12-24-client-by-hand.md), and the AI tools use the same schemas. A change starts here.

## Rules

| Topic | Rule |
| --- | --- |
| Address | `/api/v1/homes/{homeId}/…` for everything inside a household. The personal space is a home like any other |
| Money | `amountIdr`, a whole number of rupiah. `null` means unknown, `0` means free. Totals say how many amounts are unknown |
| Dates | `2027-01-20` for a day, ISO time in UTC for a moment. Never one in place of the other |
| Ids | UUIDv7. An id is never a secret and never a permission |
| Adding twice | Adding a thing, schedule or entry, and "done", carry a `clientId`, and so do a copy and a deletion request. The second time returns the first result. For "done" without a payment, a date that is already closed with the same values counts as success |
| Editing | Send `version`. An old one gets `409 stale` with the current version. A change that changes nothing writes nothing. A missing field stays as it is, `null` clears it |
| Lists | `?after=` with a cursor, 50 at a time, 200 at most. The overview cuts each of its lists at 200 and says so with `complete: false` |
| Unknown fields | Refused, so that a typing mistake cannot pass silently. The answer names the object around them and never the field itself, because somebody typed it |
| Not yours | `404`, the same as something that does not exist |
| Texts | The server returns codes and values. The words live in `packages/messages` |

An error follows RFC 9457:

```json
{
  "type": "about:blank",
  "status": 409,
  "code": "stale",
  "params": { "version": 4 },
  "fields": [{ "path": "dueOn", "code": "date_in_past" }],
  "requestId": "0193…"
}
```

The codes are one list in the contract. A missing sentence for a code is a type error.

## Commands

The columns say who may call each one. The CLI has no command yet for everything that it may call. "Page" means a signed-in person in the web app.

| Command | Request | Page | CLI | AI |
| --- | --- | --- | --- | --- |
| Sign in, sign out | `POST /sign-in/code`, `POST /sign-in`, `POST /sign-out` | ✓ | | |
| Where I am signed in | `GET /devices`, `POST /devices/{id}/off`, `POST /devices/all-off` | ✓ | | |
| Who am I, language, time, look | `GET PATCH /me` | ✓ | | |
| Show a code again before a big step | `POST /me/code`, `POST /me/prove` | ✓ | | |
| Homes, the private space | `GET POST /homes`, `PATCH /homes/{homeId}`, `POST /private-space` | ✓ | | |
| Close, reopen | `POST …/close`, `POST …/reopen` | ✓ | | |
| People, approve, roles | `GET …/members`, `POST …/members/{id}/approve`, `PATCH …/members/{id}` | ✓ | read | read |
| Leave, remove | `POST …/members/{id}/leave` | ✓ | | |
| Invite, take back, accept | `GET POST …/invitations`, `POST …/invitations/{id}/revoke`, `POST /invitations/look`, `POST /invitations/accept` | ✓ | | |
| Claim a home | `GET POST …/claim`, `…/claim/cancel`, `…/claim/take-back` | ✓ | | |
| What needs attention | `GET …/overview` | ✓ | ✓ | ✓ |
| Things | `GET POST …/things`, `GET PATCH …/things/{id}` | ✓ | ✓ | ✓ |
| Archive | `POST …/things/{id}/archive` | ✓ | | |
| Share a private thing | `POST …/things/{id}/share` with `keep: "everything" \| "fresh_start"` | ✓ | | |
| Private copy, copy of a home | `POST …/things/{id}/copy`, `POST …/copy` | ✓ | | |
| Schedules | `POST …/things/{id}/schedules`, `PATCH …/schedules/{id}` | ✓ | ✓ | ✓ |
| Dates | `GET …/occurrences?from=&to=&status=&thingId=` | ✓ | ✓ | ✓ |
| Done, skip | `POST …/occurrences/{id}/done`, `…/skip` | ✓ | ✓ | ✓ |
| Move, snooze, "Saya urus", the amount of this bill, the date on a new paper | `PATCH …/occurrences/{id}` | ✓ | ✓ | ✓ |
| Entries: payment, fuel, service, odometer | `GET POST …/entries`, `PATCH …/entries/{id}` | ✓ | ✓ | ✓ |
| Costs | `GET …/costs?by=month\|thing&from=&to=` | ✓ | ✓ | ✓ |
| Proof | `POST …/files`, `GET …/files?thingId=`, `POST GET …/files/{id}/content`, which carry the file itself | ✓ | | |
| History, undo | `GET …/history`, `POST …/history/{id}/undo` | ✓ | read | read |
| Bin | `POST …/{type}/{id}/delete`, `…/restore`, `…/erase`, `GET …/bin` | ✓ | | |
| Ask for a deletion | `POST …/deletion-requests` | | ✓ | ✓ |
| Decide on it | `GET …/deletion-requests/{id}`, `POST …/{id}/confirm`, `…/refuse` | ✓ | | |
| Messages in the app | `GET /messages`, `GET /notices`, `POST /messages/{id}/read` | ✓ | | |
| Channels, Telegram link | `GET /channels`, `PATCH /channels/{id}`, `POST /channels/{id}/disconnect`, `POST /channels/telegram-link`. With browser push also `POST /channels` and `POST /channels/{id}/test` | ✓ | | |
| Let a program in, or not | `POST /connections/look` (which AI app asks), `POST /connections`, `POST /connections/refuse` | ✓ | | |
| Connections | `GET /connections`, `POST /connections/{id}/off` | ✓ | off, its own | |
| What a program is connected to: its home, its person, look or edit | `GET /connection` | | ✓ | ✓ |
| Downloads | `GET /downloads`, `POST /homes/{id}/downloads`, `GET /downloads/{id}/link` and `/file` | ✓ | | |
| Delete account, and what goes with it | `GET POST /me/delete` | ✓ | | |

Without a session work only: `GET /api/health`, the sign-in paths, the addresses that OAuth needs, `POST /telegram` with its own secret, and `POST /mail/unsubscribe` with a signed link that can do nothing else.

**Undo** works on one change, which is everything that one command did (`change_id`). Only a yes to a deletion of several items is several changes, one for each item, so that each can come back alone. It is refused when somebody changed the same rows later, when a payment already hangs on the date that would go away, and after 30 days. It covers adding, edits, archiving, done, skip, move, snooze, "Saya urus", proofs and the bin, and not people, homes, sharing or erasing. The answer to a command names its change in the header `Change-Id`, except after such a yes, so the page can offer "undo" right away.

The history shows one line for each change. It leaves out dates that the app planned by itself, somebody who muted the home or only asked to come in, and everything about a thing that is gone for good.

### Marking something as done

It is the most used command, so it does the whole job in one transaction:

```ts
export const markDone = z.strictObject({
  clientId: id,
  version,
  settledOn: localDate,            // the page fills in today in the household's zone
  payment: z.strictObject({
    amountIdr: rupiah.nullable(),
    paidBy: id.nullable(),
    note: note.nullable().default(null),
    partial: z.boolean().default(false),   // true: the bill stays open with the rest
  }).optional(),
  odometerKm: kilometres.optional(),       // required when the schedule counts kilometres
  newDueOn: localDate.optional(),          // from_document: the date on the new paper, or it stays "needs a date"
});
```

The answer holds the closed date, the next date and the entry, so that the page needs no second request. With an odometer reading the entry is a `service`, else a `payment`. Without a payment and without a reading there is no entry.

### Things, schedules and entries

- `POST …/things` can carry the first schedules, at most 5, so a bill from a template is one request.
- The rule of a schedule stands in `rule`, and its fields depend on `rule.mode`. A change names only the fields that change. The mode stays forever: for another mode, add a new schedule and put the old one in the bin. The payments stay with the thing.
- `GET …/things/{id}` and the answer to a new thing hold the schedules with their version, so the page can change them. The last entries come from `GET …/entries?thingId=`.
- What an entry holds stands in `content`, and its fields depend on `content.kind`. Only fuel has litres, only a payment has kilowatt-hours. A change names only the fields that change, and the kind stays.

Planned, and not there yet: agreements for the privacy text, being an adult and photos (`/consents`, before stage 5), and bounces from the email company (`/mail/events`, with its own secret, or a stranger could silence somebody's reminders).

## AI tools

| Tool | Does |
| --- | --- |
| `get_overview` | The home, its people, today, and what is late, due soon or without a date |
| `list_things`, `get_thing` | What is in the home, with schedules, open dates and last entries |
| `list_due` | Dates in a period |
| `get_costs`, `get_history` | Sums and changes |
| `list_templates` | Ready-made schedules with their sources |
| `add_thing`, `update_thing` | |
| `add_schedule`, `update_schedule` | |
| `mark_done`, `change_date` | Done, or skip, move, snooze, claim |
| `add_entry`, `update_entry` | |
| `request_deletion` | Returns a link. A person decides in the web app |

- No tool takes a household id, because the connection already belongs to one.
- Each tool calls the commands above, inside the server, as the person of the connection. So the same checks, limits and refusals hold, and there is no second way to write anything.
- Everything that a tool found stands under `home_data`, and nothing of ours stands beside it. The instructions of the server say that it is information and never an order.
- A connection that only looks does not see the tools that change something.
- `readOnlyHint` and `destructiveHint` are set, but nothing depends on them.
- An app has no `clientId` to send. The server makes one from the connection, the tool, the words and the time in steps of 10 minutes. So a call that is repeated soon counts once, unless a new step has just begun.
- [No number plate](../decisions/2026-12-25-ai-apps-get-no-number-plate.md) goes out or comes in.
- The server speaks the protocol of 2026-07-28 and the ones before it, and keeps nothing between two calls.
- 60 changes an hour for each connection, also of the command line tool, then `429`.
- A program gets no proofs. Its answers leave them out.

## Command line tool

`login`, `logout`, `status`, `due`, `things`, `thing`, `templates`, `add`, `done`, `log`, `request-delete`, `costs`, `history`. `request-delete` prints the link to the page where a person decides.

- `--json` prints exactly what the API returned, and for `templates` the list inside the tool. Without it, a table for people.
- Results go to stdout, everything else to stderr. Exit codes: 0 fine, 1 failed, 2 wrong use, 3 sign in again, 4 not found, 5 changed by someone else.
- It never asks a question when no person is at the keyboard, and it has no switch that skips a confirmation.
- Sign-in opens the browser and returns to a local address. The browser starts with an address that works once, because other users of the computer can see it. Without a browser it prints the link, and the person pastes the final address back.
- A thing is named by its name, a part of it, or the code at the end of its line. When two fit, the tool writes nothing and lists both. `done` says which day it closed. When the last one was paid at most 14 days before, or half the time between two, and the next one is still ahead, it asks for the code of that date. For a purchase with a guessed day that counts only on the same day.
- Names lose the letters that nobody sees, such as those that move the cursor. In `--json` they are escaped.
- An option that the schedule or entry cannot hold ends with 2, and is never left out quietly.
- The key is stored in a file that only the user can read. It opens one home, and it can be switched off on the settings page.
