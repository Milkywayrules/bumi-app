import {
  addDays,
  changeDate,
  type Day,
  dueDate,
  type EntryContent,
  daysBetween,
  giveDate,
  id,
  limits,
  markDone,
  overview,
  page,
  period,
  type Refusal as DateRefusal,
  settle,
  settled,
  skipDate,
} from "@app/contract";
import { and, asc, eq, gt, gte, inArray, isNull, lt, lte, ne, or, type SQL, sql } from "drizzle-orm";
import type { z } from "zod";
import { entries, occurrences, schedules, things } from "../db/tables.ts";
import { Refusal } from "../http/refusal.ts";
import { guessDays } from "../kilometres.ts";
import { addDates, type DateRow, datesOf, planDates, type ScheduleRow } from "../planning.ts";
import { type AtHome, type HomeCommands, changesOf, inHome, sameVersion } from "./at-home.ts";
import { entryOfClient, type EntryRow, placeOf, saveEntry, toEntry } from "./entries.ts";
import { columnsOf, lockSchedule } from "./schedules.ts";

const inDate = inHome.extend({ dateId: id });
type DueDate = z.input<typeof dueDate>;
type Settled = z.input<typeof settled>;

/** The day that counts, as `dayThatCounts` of the contract says it. The database has an index for it. */
const theDay = sql<Day | null>`coalesce(${occurrences.movedTo}, least(${occurrences.dueOn}, ${occurrences.guessOn}))`;

export function datesCommands(atHome: HomeCommands) {
  atHome(
    {
      method: "get",
      path: "/occurrences",
      name: "listDates",
      programs: true,
      params: inHome,
      search: period,
      answer: page(dueDate),
    },
    async (at, { search: { from, to, status, thingId, after, limit } }) => {
      const place = after === undefined ? null : placeOf(after);
      const { items, more } = await dueDates(
        at,
        limit,
        notSold,
        gte(theDay, from),
        lte(theDay, to),
        status && eq(occurrences.status, status),
        thingId && eq(things.id, thingId),
        place && sql`(${theDay}, ${occurrences.id}) > (${place.day}, ${place.id})`,
      );
      const last = items.at(-1);
      return { items, next: last && more ? `${last.day}_${last.id}` : null };
    },
  );

  atHome(
    {
      method: "get",
      path: "/overview",
      name: "getOverview",
      programs: true,
      params: inHome,
      answer: overview,
    },
    async (at) => {
      const { today } = at;
      const soonEnds = addDays(today, 30);
      const open = (most: number, ...where: SQL[]) =>
        dueDates(at, most, notSold, eq(occurrences.status, "open"), ...where);
      const late = await open(limits.pageSizeMax, lt(theDay, today));
      const needsDate = await open(limits.pageSizeMax, isNull(theDay));
      const soon = await open(limits.pageSizeMax, gte(theDay, today), lte(theDay, soonEnds));
      const next = await open(1, gt(theDay, soonEnds));
      const month = today.slice(0, 7);
      const paid = await paidIn(at, month);
      const asked = await openIn(at, month);
      return {
        today,
        complete: !late.more && !needsDate.more && !soon.more,
        late: late.items,
        needsDate: needsDate.items,
        soon: soon.items,
        next: next.items[0] ?? null,
        month: { paidIdr: paid.known, openIdr: asked.known, unknown: paid.unknown + asked.unknown },
      };
    },
  );

  atHome(
    {
      method: "post",
      path: "/occurrences/{dateId}/done",
      name: "markDone",
      programs: true,
      params: inDate,
      body: markDone,
      answer: settled,
      refuses: ["stale", "already_closed", "full"],
    },
    (at, { params, body }) => finishDate(at, params.dateId, body),
  );

  atHome(
    {
      method: "post",
      path: "/occurrences/{dateId}/skip",
      name: "skipDate",
      programs: true,
      params: inDate,
      body: skipDate,
      answer: settled,
      refuses: ["stale", "already_closed"],
    },
    async (at, { params: { dateId }, body: { version, odometerKm, newDueOn } }) => {
      const { schedule, date } = await findDate(at, dateId);
      if (date.status === "skipped") return answer(at, schedule, date.id, null);
      if (date.status !== "open") throw new Refusal("already_closed");
      sameVersion(date, version);
      mustUse(schedule, newDueOn);
      await close(at, schedule, date, "skipped", null, {
        type: "skip",
        today: at.today,
        odometerKm,
        newDueOn,
      });
      await guessDays(at.db, at.home.id);
      return answer(at, schedule, date.id, null);
    },
  );

  atHome(
    {
      method: "patch",
      path: "/occurrences/{dateId}",
      name: "changeDate",
      programs: true,
      params: inDate,
      body: changeDate,
      answer: dueDate,
      refuses: ["stale", "already_closed"],
    },
    (at, { params, body }) => editDate(at, params.dateId, body),
  );
}

/** Everything that "done" does. A button in a chat calls it too. */
export async function finishDate(
  at: AtHome,
  dateId: string,
  body: z.output<typeof markDone>,
): Promise<Settled> {
  const { clientId, version, settledOn, payment, odometerKm, newDueOn } = body;
  const { schedule, date } = await findDate(at, dateId);

  const before = await entryOfClient(at, clientId);
  if (before) {
    // The same id for something else is a mistake of the client.
    if (before.occurrenceId !== date.id) throw new Refusal("already_closed");
    // Somebody took it back since then, so it is no repeat, and nothing is noted.
    if (before.deletedAt !== null) throw new Refusal("stale");
    return answer(at, schedule, date.id, before);
  }
  const hasEntry = payment !== undefined || odometerKm !== undefined;
  if (date.status !== "open") {
    if (!hasEntry && date.status === "done" && date.settledOn === settledOn)
      return answer(at, schedule, date.id, null);
    throw new Refusal("already_closed");
  }
  sameVersion(date, version);
  mustUse(schedule, newDueOn, payment?.partial);

  const { partial = false, ...paid } = payment ?? { amountIdr: null, paidBy: null, note: null };
  const content: EntryContent =
    odometerKm === undefined
      ? { kind: "payment", happenedOn: settledOn, ...paid, kwhMilli: null }
      : { kind: "service", happenedOn: settledOn, ...paid, odometerKm };
  if (!partial) {
    const dates = await datesOf(at.db, schedule);
    const purchases = dates.flatMap((each) => each.settledOn ?? []);
    // The first time, this is the purchase that somebody named at the start. After a skip it is no purchase,
    // and one after this day, or from years ago, is more likely a slip than a cylinder that lasted that long.
    const { anchorDate } = schedule;
    const isFirst = purchases.length === 0 && !dates.some((each) => each.status === "skipped");
    if (isFirst && anchorDate !== null && anchorDate <= settledOn && daysBetween(anchorDate, settledOn) < 365)
      purchases.push(anchorDate);
    await close(at, schedule, date, "done", settledOn, {
      type: "done",
      today: at.today,
      settledOn,
      odometerKm,
      newDueOn,
      purchases,
    });
  } else if (settledOn > at.today) {
    throw wrongField("settledOn", "date_in_future");
  } else {
    // A new version, so that somebody whose page is older looks again before they note the same part.
    await at.db.update(occurrences).set({ status: "open" }).where(eq(occurrences.id, date.id));
  }
  const entry = hasEntry
    ? await saveEntry(
        at,
        { clientId, thingId: schedule.thingId, occurrenceId: date.id, content },
        "payment.paidBy",
      )
    : null;
  if (odometerKm !== undefined) await guessDays(at.db, at.home.id); // the answer holds the next date
  return answer(at, schedule, date.id, entry);
}

export async function editDate(
  at: AtHome,
  dateId: string,
  { version, claimed, newDueOn, ...values }: z.output<typeof changeDate>,
): Promise<DueDate> {
  const { db, person } = at;
  const { schedule, date } = await findDate(at, dateId);
  if (date.status !== "open") throw new Refusal("already_closed");
  sameVersion(date, version);
  // Until we know the day of the paper, there is nothing to move, and we go on asking for it.
  if (date.needsDate && newDueOn === undefined && values.movedTo)
    throw wrongField("movedTo", "not_an_option");
  // Further away it is a typing mistake, and the bill would be out of sight or silent for everybody.
  const latest = date.dueOn && date.dueOn > at.today ? date.dueOn : at.today;
  if (values.movedTo && values.movedTo > addDays(latest, limits.shiftDays))
    throw wrongField("movedTo", "date_too_far");
  if (values.snoozedUntil && values.snoozedUntil > addDays(at.today, limits.shiftDays))
    throw wrongField("snoozedUntil", "date_too_far");
  let given: Partial<DateRow> = {};
  if (newDueOn !== undefined) {
    // Any other day comes from the rule, and `movedTo` changes one of them.
    if (!date.needsDate) throw wrongField("newDueOn", "not_an_option");
    const result = giveDate(schedule, date, newDueOn, await datesOf(db, schedule));
    if (!result.ok) throw wrongField(result.path, result.code);
    await db.update(schedules).set(columnsOf(result.rule)).where(eq(schedules.id, schedule.id));
    given = { dueOn: result.date.dueOn, needsDate: false };
  }
  // Taking what somebody else took is fine, because people at home talk to each other.
  const claimedBy = claimed === undefined ? undefined : claimed ? person.id : null;
  const changes = changesOf(date, { ...values, ...given, claimedBy });
  if (changes) await db.update(occurrences).set(changes).where(eq(occurrences.id, date.id));
  return (await dueDates(at, 1, eq(occurrences.id, date.id))).items[0]!;
}

/** One date with what a list shows beside it. */
export async function dateOf(at: AtHome, dateId: string): Promise<DueDate> {
  const [found] = (await dueDates(at, 1, eq(occurrences.id, dateId))).items;
  if (!found) throw new Refusal("not_found");
  return found;
}

const wrongField = (path: string, code: DateRefusal["code"] | "not_an_option" | "date_too_far") =>
  new Refusal("invalid", { fields: [{ path, code }] });

/** Only a paper has a new date, and only when it is done. Otherwise the day would be lost without a word. */
function mustUse({ mode }: ScheduleRow, newDueOn: Day | undefined, partial = false): void {
  if (newDueOn !== undefined && (partial || mode !== "from_document"))
    throw wrongField("newDueOn", "not_an_option");
}

/** Finds a date and holds its schedule, so that two people never close the same date. */
async function findDate(at: AtHome, dateId: string): Promise<{ schedule: ScheduleRow; date: DateRow }> {
  const { db, home } = at;
  const here = and(
    eq(occurrences.id, dateId),
    eq(occurrences.householdId, home.id),
    ne(occurrences.status, "replaced"),
  );
  const [found] = await db.select({ scheduleId: occurrences.scheduleId }).from(occurrences).where(here);
  const schedule = found && (await lockSchedule(at, found.scheduleId));
  // Again, because it could have changed while we waited.
  const [date] = schedule ? await db.select().from(occurrences).where(here) : [];
  if (!schedule || !date) throw new Refusal("not_found");
  return { schedule, date };
}

async function close(
  { db, today }: AtHome,
  schedule: ScheduleRow,
  date: DateRow,
  status: "done" | "skipped",
  settledOn: Day | null,
  how: Parameters<typeof settle>[2],
) {
  const result = settle(schedule, date, how);
  if (!result.ok) throw wrongField(result.path, result.code);
  await db.update(occurrences).set({ status, settledOn }).where(eq(occurrences.id, date.id));
  if (result.rule !== schedule)
    await db.update(schedules).set(columnsOf(result.rule)).where(eq(schedules.id, schedule.id));
  if (result.next) await addDates(db, schedule, [result.next]);
  await planDates(db, { ...schedule, ...result.rule }, today);
}

async function answer(
  at: AtHome,
  schedule: ScheduleRow,
  dateId: string,
  entry: EntryRow | null,
): Promise<Settled> {
  const { items: closed } = await dueDates(at, 1, eq(occurrences.id, dateId));
  const { items: open } = await dueDates(
    at,
    1,
    eq(schedules.id, schedule.id),
    eq(occurrences.status, "open"),
    ne(occurrences.id, dateId),
  );
  return { date: closed[0]!, next: open[0] ?? null, entry: entry && (await toEntry(at, entry)) };
}

/** What was sold asks for nothing any more, but its history stays. */
const notSold = or(isNull(things.archivedAt), ne(occurrences.status, "open"))!;

/** Dates with what a list shows beside them, the earliest first and those without a day last. */
async function dueDates(
  { db, home }: AtHome,
  most: number,
  ...where: (SQL | "" | null | undefined)[]
): Promise<{ items: DueDate[]; more: boolean }> {
  const found = await db
    .select({
      date: occurrences,
      day: theDay,
      schedule: schedules,
      thing: { id: things.id, name: things.name, kind: things.kind, template: things.template },
    })
    .from(occurrences)
    .innerJoin(schedules, eq(schedules.id, occurrences.scheduleId))
    .innerJoin(things, eq(things.id, schedules.thingId))
    .where(
      and(
        eq(occurrences.householdId, home.id),
        ne(occurrences.status, "replaced"),
        isNull(schedules.deletedAt),
        isNull(things.deletedAt),
        ...where.map((condition) => condition || undefined),
      ),
    )
    .orderBy(sql`${theDay} asc nulls last`, asc(occurrences.id))
    .limit(most + 1);
  const rows = found.slice(0, most);
  const ids = rows.map(({ date }) => date.id);
  const payments =
    ids.length === 0
      ? []
      : await db
          .select({ dateId: entries.occurrenceId, known: knownSum, unknown: unknownCount })
          .from(entries)
          .where(and(inArray(entries.occurrenceId, ids), isNull(entries.deletedAt)))
          .groupBy(entries.occurrenceId);
  const paidFor = new Map(payments.map((paid) => [paid.dateId, paid]));
  const items = rows.map(({ date, day, schedule, thing }) => ({
    ...date,
    thing,
    schedule: { ...schedule, countsKm: schedule.everyKm !== null },
    status: date.status as DueDate["status"],
    day,
    paidIdr: paidFor.get(date.id)?.known ?? 0,
    paidUnknown: paidFor.get(date.id)?.unknown ?? 0,
  }));
  return { items, more: found.length > most };
}

// A sum that JavaScript cannot hold stops at the largest one, so that the page still opens.
const sumOf = (amounts: SQL) =>
  sql<number>`least(coalesce(sum(${amounts}), 0), ${Number.MAX_SAFE_INTEGER}::bigint)`.mapWith(Number);
export const knownSum = sumOf(sql`${entries.amountIdr}`);
export const unknownCount = sql<number>`count(*) filter (where ${entries.amountIdr} is null)`.mapWith(Number);

/** What the open dates of one calendar month still ask for: the bill, else the usual amount. */
async function openIn({ db, home }: AtHome, month: string) {
  const asked = sql`coalesce(${occurrences.billedIdr}, ${schedules.expectedIdr})`;
  const paid = sql`(select coalesce(sum(${entries.amountIdr}), 0) from ${entries}
    where ${entries.occurrenceId} = ${occurrences.id} and ${entries.deletedAt} is null)`;
  const [row] = await db
    .select({
      known: sumOf(sql`greatest(0, ${asked} - ${paid})`),
      unknown: sql<number>`count(*) filter (where ${asked} is null)`.mapWith(Number),
    })
    .from(occurrences)
    .innerJoin(schedules, eq(schedules.id, occurrences.scheduleId))
    .innerJoin(things, eq(things.id, schedules.thingId))
    .where(
      and(
        eq(occurrences.householdId, home.id),
        eq(occurrences.status, "open"),
        isNull(schedules.deletedAt),
        isNull(things.deletedAt),
        notSold,
        inMonth(theDay, month),
      ),
    );
  return row!;
}

const inMonth = (day: SQL | typeof entries.happenedOn, month: string): SQL =>
  sql`${day} >= ${`${month}-01`}::date and ${day} < ${`${month}-01`}::date + interval '1 month'`;

/** A reading or a note costs nothing, so it has no unknown amount either. */
export const isCost = sql`${entries.kind} in ('payment', 'fuel', 'service')`;

/** What was paid in one calendar month, such as 2027-01. */
async function paidIn({ db, home }: AtHome, month: string) {
  const [row] = await db
    .select({ known: knownSum, unknown: unknownCount })
    .from(entries)
    .innerJoin(things, eq(things.id, entries.thingId))
    .where(
      and(
        eq(entries.householdId, home.id),
        isNull(entries.deletedAt),
        isNull(things.deletedAt),
        isCost,
        inMonth(entries.happenedOn, month),
      ),
    );
  return row!;
}
