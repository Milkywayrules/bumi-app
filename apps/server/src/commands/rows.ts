import { and, eq, exists, isNotNull, isNull } from "drizzle-orm";
import type { Db } from "../db/as-person.ts";
import { entries, memberships, type schedules, things } from "../db/tables.ts";
import { Refusal } from "../http/refusal.ts";
import type { AtHome } from "./at-home.ts";

/** The row that somebody wants to change, or the reason why not. */
export function sameVersion<Row extends { version: number }>(row: Row | undefined, version: number): Row {
  if (!row) throw new Refusal("not_found");
  if (row.version !== version) throw new Refusal("stale", { params: { version: row.version } });
  return row;
}

type Mentioned<T> = { [Key in keyof T]?: Exclude<T[Key], undefined> };

/** Leaves out what the person did not mention. */
export const mentioned = <T extends object>(values: T): Mentioned<T> =>
  Object.fromEntries(Object.entries(values).filter(([, value]) => value !== undefined)) as Mentioned<T>;

/**
 * What the person mentioned and what is different now. Null when that is nothing, so that nothing is
 * saved and the next person does not get `stale` for it.
 */
export function changesOf<T extends object>(
  row: { [Key in keyof T]: unknown },
  values: T,
): Mentioned<T> | null {
  const changed = Object.entries(mentioned(values)).filter(
    // A list, such as the reminder days, is the same when it holds the same.
    ([key, value]) => JSON.stringify(value) !== JSON.stringify(row[key as keyof T]),
  );
  return changed.length > 0 ? (Object.fromEntries(changed) as Mentioned<T>) : null;
}

/**
 * Refuses what one home cannot hold any more. Call it after adding, so that a repeated request still works.
 * Two requests at the same moment can pass it by a few, which does no harm.
 */
export async function mustFit(
  { db, home }: AtHome,
  table: typeof things | typeof schedules | typeof entries,
  most: number,
): Promise<void> {
  if ((await db.$count(table, eq(table.householdId, home.id))) > most)
    throw new Refusal("full", { params: { most } });
}

/**
 * Refuses somebody who does not live here. A person in charge has to live here now. An old payment
 * can also be from somebody who left.
 */
export async function mustLiveHere(
  { db, home }: AtHome,
  people: Record<string, string | null | undefined>,
  when: "now" | "ever" = "now",
): Promise<void> {
  const asked = Object.entries(people).filter(([, person]) => person);
  if (asked.length === 0) return;
  const here = await db
    .select({ personId: memberships.personId })
    .from(memberships)
    .where(
      and(
        eq(memberships.householdId, home.id),
        isNotNull(memberships.approvedAt),
        when === "now" ? isNull(memberships.leftAt) : undefined,
      ),
    );
  const wrong = asked.filter(([, person]) => !here.some(({ personId }) => personId === person));
  if (wrong.length > 0) {
    const fields = wrong.map(([path]) => ({ path, code: "not_an_option" as const }));
    throw new Refusal("invalid", { fields });
  }
}

export type EntryRow = typeof entries.$inferSelect;
export type ThingRow = typeof things.$inferSelect;

/** Finds a thing that is not in the bin. To change it, hold it, so that two people never do it at once. */
export async function thingRow({ db, home }: AtHome, thingId: string, hold = false): Promise<ThingRow> {
  const found = db
    .select()
    .from(things)
    .where(and(eq(things.id, thingId), eq(things.householdId, home.id), isNull(things.deletedAt)));
  const [row] = await (hold ? found.for("update") : found);
  if (!row) throw new Refusal("not_found");
  return row;
}

/**
 * True when the thing is not in the bin. As a condition and not as a join, because `for update` would
 * lock the joined thing as well.
 */
export const notInBin = (db: Db, thingId: typeof entries.thingId | typeof schedules.thingId) =>
  exists(
    db
      .select({ id: things.id })
      .from(things)
      .where(and(eq(things.id, thingId), isNull(things.deletedAt))),
  );

/** Finds an entry that is not in the bin, and whose thing is not there either. */
export async function entryRow({ db, home }: AtHome, entryId: string, hold = false): Promise<EntryRow> {
  const found = db
    .select()
    .from(entries)
    .where(
      and(
        eq(entries.id, entryId),
        eq(entries.householdId, home.id),
        isNull(entries.deletedAt),
        notInBin(db, entries.thingId),
      ),
    );
  const [row] = await (hold ? found.for("update") : found);
  if (!row) throw new Refusal("not_found");
  return row;
}
