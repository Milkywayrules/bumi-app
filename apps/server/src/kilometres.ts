import { type Day, daysBetween, guessDay } from "@app/contract";
import { and, asc, eq, isNotNull, isNull } from "drizzle-orm";
import type { Db } from "./db/as-person.ts";
import { entries, occurrences, schedules, things } from "./db/tables.ts";

/** A guess that moves by so few days stays, or every litre of fuel would bring the same reminder again. */
const sameGuess = 3;

/**
 * Works out again when the things of a home will reach their kilometres. Every command that changes a home ends
 * with it, because a reading comes, changes and goes in many ways: with a service, with fuel, from the bin, or
 * by taking something back.
 */
export async function guessDays(db: Db, householdId: string): Promise<void> {
  const waiting = await db
    .select({
      id: occurrences.id,
      thingId: schedules.thingId,
      dueKm: occurrences.dueKm,
      guessOn: occurrences.guessOn,
      anchorDate: schedules.anchorDate,
      anchorKm: schedules.anchorKm,
    })
    .from(occurrences)
    .innerJoin(schedules, eq(schedules.id, occurrences.scheduleId))
    .innerJoin(things, eq(things.id, schedules.thingId))
    .where(
      and(
        eq(occurrences.householdId, householdId),
        eq(occurrences.status, "open"),
        isNotNull(occurrences.dueKm),
        isNull(schedules.deletedAt),
        isNull(things.deletedAt),
      ),
    )
    // Two people at once take the rows in the same order.
    .orderBy(asc(occurrences.id));
  if (waiting.length === 0) return;

  const readings = await db
    .select({ thingId: entries.thingId, day: entries.happenedOn, km: entries.odometerKm })
    .from(entries)
    .where(
      and(eq(entries.householdId, householdId), isNotNull(entries.odometerKm), isNull(entries.deletedAt)),
    )
    .orderBy(asc(entries.happenedOn), asc(entries.id));
  for (const { id, thingId, dueKm, guessOn, anchorDate, anchorKm } of waiting) {
    const own = readings.flatMap((one) => (one.thingId === thingId ? [{ day: one.day, km: one.km! }] : []));
    // The kilometres that somebody typed with the rule count until the first reading is older than them.
    if (anchorDate !== null && anchorKm !== null && !own.some(({ day }) => day <= anchorDate))
      own.push({ day: anchorDate, km: anchorKm });
    const guess = guessDay(dueKm!, own);
    const isReached = own.some(({ km }) => km >= dueKm!);
    if (isSame(guessOn, guess, isReached)) continue;
    await db.update(occurrences).set({ guessOn: guess }).where(eq(occurrences.id, id));
  }
}

function isSame(before: Day | null, now: Day | null, isReached: boolean): boolean {
  if (before === null || now === null || isReached) return before === now;
  return Math.abs(daysBetween(before, now)) <= sameGuess;
}
