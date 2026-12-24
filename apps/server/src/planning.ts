import { type Day, plan, type PlannedDate, type Rule } from "@app/contract";
import { eq } from "drizzle-orm";
import type { Db } from "./db/as-person.ts";
import { occurrences, schedules } from "./db/tables.ts";

export type ScheduleRow = typeof schedules.$inferSelect;
export type DateRow = typeof occurrences.$inferSelect;

export const datesOf = (db: Db, scheduleId: string): Promise<DateRow[]> =>
  db.select().from(occurrences).where(eq(occurrences.scheduleId, scheduleId));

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
  const dates = await datesOf(db, schedule.id);
  await addDates(db, schedule, plan(schedule, dates, today, from ? { from } : {}));
}
