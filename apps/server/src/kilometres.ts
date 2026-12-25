import { type Day, daysBetween, guessDay } from "@app/contract";
import { and, asc, eq, gt, inArray, isNotNull, isNull, or, sql } from "drizzle-orm";
import type { Db } from "./db/as-person.ts";
import { entries, occurrences, schedules, things } from "./db/tables.ts";

/** A guess that moves by so few days stays, or every litre of fuel would bring the same reminder again. */
const sameGuess = 3;
type Reading = { day: Day; km: number };

// Somebody typed the kilometres of a rule, or they come from the work itself. After skipping, they are worked
// out, and nobody read them anywhere. What a copy marks as skipped was skipped by nobody.
const wasSkipped = sql<boolean>`exists (select from app.occurrence s
  where s.schedule_id = ${schedules.id} and s.status = 'skipped' and s.settled_by is not null)`;

/**
 * Works out again when the things of a home will reach their kilometres. Every command that changes a home ends
 * with it, because a reading comes, changes and goes in many ways: with a service, with fuel, from the bin, or
 * by taking something back. Only one command at a time may do this in a home, see `enter`.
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
      wasSkipped,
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
    .orderBy(asc(occurrences.id)); // as everybody does who changes several of them
  if (waiting.length === 0) return;

  const rows = await db
    .select({
      thingId: entries.thingId,
      day: entries.happenedOn,
      km: entries.odometerKm,
      deletedAt: entries.deletedAt,
    })
    .from(entries)
    .where(
      and(
        eq(entries.householdId, householdId),
        inArray(entries.kind, ["fuel", "service", "odometer"]),
        // Fuel that never had a reading says nothing. Once somebody changed it, it can have lost one.
        or(isNotNull(entries.odometerKm), gt(entries.version, 1)),
      ),
    )
    .orderBy(asc(entries.happenedOn), asc(entries.odometerKm));
  const readings = new Map<string, Reading[]>();
  for (const { thingId, day, km, deletedAt } of rows) {
    const own = readings.get(thingId) ?? [];
    if (deletedAt === null && km !== null) own.push({ day, km });
    readings.set(thingId, own);
  }

  for (const { id, thingId, dueKm, guessOn, anchorDate, anchorKm, wasSkipped: skipped } of waiting) {
    const own = readings.get(thingId);
    // A copy has the guess of the first one, and none of its entries. A reading that somebody took out of an
    // entry leaves the entry here, so its guess goes too.
    if (!own) continue;
    const isStart =
      anchorDate !== null && anchorKm !== null && !skipped && !(own[0] && own[0].day <= anchorDate);
    const all = isStart ? [{ day: anchorDate, km: anchorKm }, ...own] : own;
    const guess = guessDay(dueKm!, all);
    if (isSame(guessOn, guess, own.at(-1)?.day ?? null)) continue;
    await db.update(occurrences).set({ guessOn: guess }).where(eq(occurrences.id, id));
  }
}

/** A day up to the last reading is no guess any more, because the kilometres were there. */
function isSame(before: Day | null, now: Day | null, lastRead: Day | null): boolean {
  if (before === null || now === null || (lastRead !== null && now <= lastRead)) return before === now;
  return Math.abs(daysBetween(before, now)) <= sameGuess;
}
