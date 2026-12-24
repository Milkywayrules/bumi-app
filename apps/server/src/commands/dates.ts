import {
  addDays,
  changeDate,
  type Day,
  dueDate,
  type EntryContent,
  giveDate,
  id,
  listOf,
  markDone,
  overview,
  period,
  type Refusal as DateRefusal,
  settle,
  settled,
  skipDate,
} from "@app/contract";
import { and, asc, eq, gte, isNull, lte, ne, or, type SQL, sql } from "drizzle-orm";
import type { z } from "zod";
import { entries, occurrences, schedules, things } from "../db/tables.ts";
import { Refusal } from "../http/refusal.ts";
import { addDates, type DateRow, datesOf, planDates, type ScheduleRow } from "../planning.ts";
import { type AtHome, type HomeCommands, inHome, mentioned, sameVersion } from "./at-home.ts";
import { entryOfClient, type EntryRow, saveEntry, toEntry } from "./entries.ts";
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
      params: inHome,
      search: period,
      answer: listOf(dueDate),
    },
    async (at, { search: { from, to, status, thingId } }) => ({
      items: await dueDates(
        at,
        gte(theDay, from),
        lte(theDay, to),
        status && eq(occurrences.status, status),
        thingId && eq(things.id, thingId),
      ),
    }),
  );

  atHome(
    { method: "get", path: "/overview", name: "getOverview", params: inHome, answer: overview },
    async (at) => {
      const { today } = at;
      const open = await dueDates(at, eq(occurrences.status, "open"));
      const withDay = open.filter((date): date is DueDate & { day: Day } => date.day !== null);
      const soonEnds = addDays(today, 30);
      const month = today.slice(0, 7);
      const ofMonth = withDay.filter(({ day }) => day.startsWith(month));
      const asked = ofMonth.map((date) => date.billedIdr ?? date.schedule.expectedIdr);
      const paid = await paidIn(at, month);
      return {
        today,
        late: withDay.filter(({ day }) => day < today),
        needsDate: open.filter(({ day }) => day === null),
        soon: withDay.filter(({ day }) => day >= today && day <= soonEnds),
        next: withDay.find(({ day }) => day > soonEnds) ?? null,
        month: {
          paidIdr: paid.known,
          // What was paid in parts is not open any more.
          openIdr: ofMonth.reduce((sum, date, i) => sum + Math.max(0, (asked[i] ?? 0) - date.paidIdr), 0),
          unknown: paid.unknown + asked.filter((amount) => amount === null).length,
        },
      };
    },
  );

  atHome(
    {
      method: "post",
      path: "/occurrences/{dateId}/done",
      name: "markDone",
      params: inDate,
      body: markDone,
      answer: settled,
      refuses: ["stale", "already_closed"],
    },
    async (at, { params: { dateId }, body }) => {
      const { clientId, version, settledOn, payment, odometerKm, newDueOn } = body;
      const { schedule, date } = await findDate(at, dateId);

      const before = await entryOfClient(at, clientId);
      if (before) {
        // The same id for something else is a mistake of the client.
        if (before.occurrenceId !== date.id) throw new Refusal("already_closed");
        return answer(at, schedule, date.id, before);
      }
      const hasEntry = payment !== undefined || odometerKm !== undefined;
      if (date.status !== "open") {
        if (!hasEntry && date.status === "done" && date.settledOn === settledOn)
          return answer(at, schedule, date.id, null);
        throw new Refusal("already_closed");
      }
      sameVersion(date, version);

      const { partial = false, ...paid } = payment ?? { amountIdr: null, paidBy: null, note: null };
      const content: EntryContent =
        odometerKm === undefined
          ? { kind: "payment", happenedOn: settledOn, ...paid, kwhMilli: null }
          : { kind: "service", happenedOn: settledOn, ...paid, odometerKm };
      if (!partial) {
        const dates = await datesOf(at.db, schedule.id);
        const purchases = dates.flatMap((each) => each.settledOn ?? []);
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
      }
      const entry = hasEntry
        ? await saveEntry(
            at,
            { clientId, thingId: schedule.thingId, occurrenceId: date.id, content },
            "payment.paidBy",
          )
        : null;
      return answer(at, schedule, date.id, entry);
    },
  );

  atHome(
    {
      method: "post",
      path: "/occurrences/{dateId}/skip",
      name: "skipDate",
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
      await close(at, schedule, date, "skipped", null, {
        type: "skip",
        today: at.today,
        odometerKm,
        newDueOn,
      });
      return answer(at, schedule, date.id, null);
    },
  );

  atHome(
    {
      method: "patch",
      path: "/occurrences/{dateId}",
      name: "changeDate",
      params: inDate,
      body: changeDate,
      answer: dueDate,
      refuses: ["stale", "already_closed"],
    },
    async (at, { params: { dateId }, body: { version, claimed, newDueOn, ...values } }) => {
      const { db, person, today } = at;
      const { schedule, date } = await findDate(at, dateId);
      if (date.status !== "open") throw new Refusal("already_closed");
      sameVersion(date, version);
      let given: Partial<DateRow> = {};
      if (newDueOn !== undefined) {
        // Any other day comes from the rule, and `movedTo` changes one of them.
        if (!date.needsDate) throw wrongField("newDueOn", "not_an_option");
        const result = giveDate(schedule, date, newDueOn, await datesOf(db, schedule.id));
        if (!result.ok) throw wrongField(result.path, result.code);
        await db.update(schedules).set(columnsOf(result.rule)).where(eq(schedules.id, schedule.id));
        given = { dueOn: result.date.dueOn, needsDate: false };
      }
      // Taking what somebody else took is fine, because people at home talk to each other.
      const claimedBy = claimed === undefined ? undefined : claimed ? person.id : null;
      const wanted = mentioned({ ...values, ...given, claimedBy });
      const changes =
        wanted && Object.entries(wanted).some(([key, value]) => date[key as keyof DateRow] !== value)
          ? wanted
          : null;
      if (changes) await db.update(occurrences).set(changes).where(eq(occurrences.id, date.id));
      if (newDueOn !== undefined) await planDates(db, schedule, today);
      return (await dueDates(at, eq(occurrences.id, date.id)))[0]!;
    },
  );
}

const wrongField = (path: string, code: DateRefusal["code"] | "not_an_option") =>
  new Refusal("invalid", { fields: [{ path, code }] });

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
  const [date] = await dueDates(at, eq(occurrences.id, dateId));
  const open = await dueDates(at, eq(schedules.id, schedule.id), eq(occurrences.status, "open"));
  return {
    date: date!,
    next: open.find((each) => each.id !== dateId) ?? null,
    entry: entry && (await toEntry(at, entry)),
  };
}

/** Dates with what a list shows beside them, the earliest first and those without a day last. */
async function dueDates(
  { db, home }: AtHome,
  ...where: (SQL | false | "" | undefined)[]
): Promise<DueDate[]> {
  const payments = db
    .select({
      occurrenceId: entries.occurrenceId,
      known: sql<number>`coalesce(sum(${entries.amountIdr}), 0)`.mapWith(Number).as("known"),
      unknown: sql<number>`count(*) filter (where ${entries.amountIdr} is null)`
        .mapWith(Number)
        .as("unknown"),
    })
    .from(entries)
    .where(and(eq(entries.householdId, home.id), isNull(entries.deletedAt)))
    .groupBy(entries.occurrenceId)
    .as("payments");
  const rows = await db
    .select({
      date: occurrences,
      day: theDay,
      schedule: schedules,
      thing: { id: things.id, name: things.name, kind: things.kind, template: things.template },
      paidIdr: payments.known,
      paidUnknown: payments.unknown,
    })
    .from(occurrences)
    .innerJoin(schedules, eq(schedules.id, occurrences.scheduleId))
    .innerJoin(things, eq(things.id, schedules.thingId))
    .leftJoin(payments, eq(payments.occurrenceId, occurrences.id))
    .where(
      and(
        eq(occurrences.householdId, home.id),
        ne(occurrences.status, "replaced"),
        isNull(schedules.deletedAt),
        isNull(things.deletedAt),
        // What was sold asks for nothing any more, but its history stays.
        or(isNull(things.archivedAt), ne(occurrences.status, "open")),
        ...where.map((condition) => condition || undefined),
      ),
    )
    .orderBy(sql`${theDay} asc nulls last`, asc(occurrences.id));
  return rows.map(({ date, day, schedule, thing, paidIdr, paidUnknown }) => ({
    ...date,
    thing,
    schedule: { ...schedule, countsKm: schedule.everyKm !== null },
    status: date.status as DueDate["status"],
    day,
    paidIdr: paidIdr ?? 0,
    paidUnknown: paidUnknown ?? 0,
  }));
}

/** What was paid in one calendar month, such as 2027-01. */
async function paidIn({ db, home }: AtHome, month: string) {
  const costs = sql`${entries.kind} in ('payment', 'fuel', 'service')`;
  const [row] = await db
    .select({
      known: sql<number>`coalesce(sum(${entries.amountIdr}), 0)`.mapWith(Number),
      unknown: sql<number>`count(*) filter (where ${entries.amountIdr} is null)`.mapWith(Number),
    })
    .from(entries)
    .innerJoin(things, eq(things.id, entries.thingId))
    .where(
      and(
        eq(entries.householdId, home.id),
        isNull(entries.deletedAt),
        isNull(things.deletedAt),
        costs,
        sql`to_char(${entries.happenedOn}, 'YYYY-MM') = ${month}`,
      ),
    );
  return row!;
}
