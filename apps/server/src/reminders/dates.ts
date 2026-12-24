import { and, asc, eq, gt, isNull } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import type { Pool } from "pg";
import { households, schedules, things } from "../db/tables.ts";
import { errorKind, log } from "../log.ts";
import { planDates } from "../planning.ts";
import { dayIn } from "../time.ts";

const atOnce = 500;

/**
 * Gives every schedule the dates that it needs now. One that is broken never stops the others. The answer is
 * whether nearly all of them worked, because without new dates the reminders end weeks later.
 */
export async function planEverySchedule(pool: Pool, now: Date, stopped?: AbortSignal): Promise<boolean> {
  const db = drizzle(pool);
  let after: string | undefined;
  let all = 0;
  let failed = 0;
  for (;;) {
    const rows = await db
      .select({ id: schedules.id, timeZone: households.timeZone })
      .from(schedules)
      .innerJoin(things, eq(things.id, schedules.thingId))
      .innerJoin(households, eq(households.id, schedules.householdId))
      .where(
        and(
          isNull(schedules.deletedAt),
          isNull(things.deletedAt),
          isNull(things.archivedAt),
          isNull(households.deletedAt),
          after ? gt(schedules.id, after) : undefined,
        ),
      )
      .orderBy(asc(schedules.id))
      .limit(atOnce);
    for (const { id, timeZone } of rows) {
      if (stopped?.aborted) return true;
      all++;
      try {
        await db.transaction(async (tx) => {
          // Somebody who changes it now plans its dates too, so we do not wait for them.
          const [schedule] = await tx
            .select()
            .from(schedules)
            .where(and(eq(schedules.id, id), isNull(schedules.deletedAt)))
            .for("update", { skipLocked: true });
          if (schedule) await planDates(tx, schedule, dayIn(timeZone, now));
        });
      } catch (error) {
        failed++;
        log("a schedule cannot be planned", { schedule: id, ...errorKind(error) });
      }
    }
    if (rows.length < atOnce) return failed * 10 <= all;
    after = rows.at(-1)!.id;
  }
}
