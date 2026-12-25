import type { dueDate } from "@app/contract";
import { and, asc, eq, inArray, isNull, ne, or, type SQL, sql } from "drizzle-orm";
import type { z } from "zod";
import { theDay } from "../db/conditions.ts";
import { entries, occurrences, schedules, things } from "../db/tables.ts";
import type { AtHome } from "./at-home.ts";

export type DueDate = z.input<typeof dueDate>;

/** What was sold asks for nothing any more, but its history stays. */
export const notSold = or(isNull(things.archivedAt), ne(occurrences.status, "open"))!;

/** Dates with what a list shows beside them, the earliest first and those without a day last. */
export async function dueDates(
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
export async function openIn({ db, home }: AtHome, month: string) {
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
export async function paidIn({ db, home }: AtHome, month: string) {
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
