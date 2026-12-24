import { type Day, plan, type PlannedDate, type Rule } from "@app/contract";
import { and, eq, ne, or } from "drizzle-orm";
import type { Db } from "./db/as-person.ts";
import { occurrences, schedules } from "./db/tables.ts";

export type ScheduleRow = typeof schedules.$inferSelect;
export type DateRow = typeof occurrences.$inferSelect;

/**
 * The dates that the engine needs. Of the replaced ones it only needs those of this rule, and the others
 * would grow with every change.
 */
export const datesOf = (
  db: Db,
  { id, ruleVersion }: Pick<ScheduleRow, "id" | "ruleVersion">,
): Promise<DateRow[]> =>
  db
    .select()
    .from(occurrences)
    .where(
      and(
        eq(occurrences.scheduleId, id),
        or(ne(occurrences.status, "replaced"), eq(occurrences.ruleVersion, ruleVersion)),
      ),
    );

export async function addDates(
  db: Db,
  { id, householdId }: Pick<ScheduleRow, "id" | "householdId">,
  dates: (PlannedDate & Partial<DateRow>)[],
): Promise<void> {
  if (dates.length === 0) return;
  await db
    .insert(occurrences)
    .values(dates.map((date) => ({ ...date, householdId, scheduleId: id })))
    // The page and the worker can plan at the same moment.
    .onConflictDoNothing();
}

/** Adds the dates that a schedule needs now. Give it the schedule as it is after a change. */
export async function planDates(
  db: Db,
  schedule: Pick<ScheduleRow, "id" | "householdId"> & Rule,
  today: Day,
  from?: Day | null,
): Promise<void> {
  const dates = await datesOf(db, schedule);
  await addDates(db, schedule, plan(schedule, dates, today, from ? { from } : {}));
}
