import { type ChangeKind, undo } from "@app/contract";
import { and, eq, getTableColumns, inArray, isNotNull, isNull, notInArray, or } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";
import { entries, files, memberships, occurrences, schedules, things } from "../db/tables.ts";
import { Refusal } from "../http/refusal.ts";
import { planDates } from "../planning.ts";
import type { AtHome } from "./at-home.ts";
import { columnsOf, lockSchedule } from "./schedules.ts";

export type ObjectType = "thing" | "schedule" | "occurrence" | "entry" | "file";

/** What one change did to one row: the columns as they were before it, and as they were after it. */
export type Part = {
  type: string;
  id: string;
  isNew: boolean;
  before: Record<string, unknown>;
  after: Record<string, unknown>;
};

/** Whether this was in use before the change, and comes back when the change goes. */
export const stood = (part: Part) => !part.isNew && part.before["status"] !== "replaced";

/** Nobody else changes these rows until this command is done. Schedules go first, as in every command. */
export async function hold(at: AtHome, parts: Part[]): Promise<void> {
  const { db, home } = at;
  const idsOf = (type: ObjectType) => parts.filter((part) => part.type === type).map((part) => part.id);
  const dates = idsOf("occurrence");
  const plans = await db
    .select({ id: occurrences.scheduleId })
    .from(occurrences)
    .where(and(eq(occurrences.householdId, home.id), inArray(occurrences.id, dates)));
  for (const [table, ids] of [
    [schedules, [...new Set([...idsOf("schedule"), ...plans.map((plan) => plan.id)])]],
    [things, idsOf("thing")],
    [entries, idsOf("entry")],
    [files, idsOf("file")],
  ] as const)
    if (ids.length > 0)
      await db
        .select({ id: table.id })
        .from(table)
        .where(and(eq(table.householdId, home.id), inArray(table.id, [...ids])))
        .orderBy(table.id)
        .for("update");
}

const bin = (isDeleted: boolean) => ({ deletedAt: isDeleted ? new Date() : null });

/** Gives every row of one change what it had before. The caller has checked that nothing changed since. */
export async function takeBack(at: AtHome, kind: ChangeKind, parts: Part[]): Promise<void> {
  const { db, home } = at;
  const of = (type: ObjectType) => parts.filter((part) => part.type === type);
  for (const thing of of("thing")) {
    const { archivedAt, deletedAt, ...values } = valuesOf(things, thing.before, thingColumns);
    const when = {
      ...(archivedAt !== undefined && { archivedAt: archivedAt === null ? null : new Date() }),
      ...(deletedAt !== undefined && bin(deletedAt !== null)),
    };
    await db
      .update(things)
      .set(thing.isNew ? bin(true) : { ...values, ...when })
      .where(and(eq(things.householdId, home.id), eq(things.id, thing.id)));
    // Its schedules and dates come and go with it.
    if (thing.isNew) return;
  }
  for (const entry of of("entry")) {
    const { deletedAt, ...values } = valuesOf(entries, entry.before, entryColumns);
    await db
      .update(entries)
      .set(entry.isNew ? bin(true) : { ...values, ...(deletedAt !== undefined && bin(deletedAt !== null)) })
      .where(and(eq(entries.householdId, home.id), eq(entries.id, entry.id)));
  }
  for (const proof of of("file"))
    await db
      .update(files)
      .set(bin(kind !== "proof_deleted"))
      .where(and(eq(files.householdId, home.id), eq(files.id, proof.id)));
  if (kind === "paid" || kind === "skipped") return reopen(at, parts);
  for (const plan of of("schedule")) await scheduleBack(at, plan, of("occurrence"));
  // A rule goes back together with its dates.
  if (of("schedule").some((plan) => Object.hasOwn(plan.before, "rule_version"))) return;
  for (const date of of("occurrence")) if (!date.isNew) await dateBack(at, date);
}

const thingColumns = ["name", "forWhom", "note", "details", "archivedAt", "deletedAt"] as const;
const entryColumns = [
  "happenedOn",
  "amountIdr",
  "odometerKm",
  "quantityMilli",
  "quantityUnit",
  "fullTank",
  "paidBy",
  "note",
  "deletedAt",
] as const;

/** The date asks again. Where the next one counted from it, that one goes away. */
async function reopen(at: AtHome, parts: Part[]): Promise<void> {
  const { db, home } = at;
  const closed = parts.find((part) => part.type === "occurrence" && !part.isNew)!;
  const [date] = await db
    .select()
    .from(occurrences)
    .where(and(eq(occurrences.householdId, home.id), eq(occurrences.id, closed.id)));
  const schedule = date && (await lockSchedule(at, date.scheduleId));
  if (!schedule) throw new Refusal("not_found");
  const plan = parts.find((part) => part.type === "schedule");
  const before = plan ? valuesOf(schedules, plan.before, ruleColumns) : {};
  const { rule, reopened, replaceNext } = undo(schedule, { ...schedule, ...before });
  if (replaceNext)
    await db
      .update(occurrences)
      .set({ status: "replaced" })
      .where(and(eq(occurrences.scheduleId, schedule.id), eq(occurrences.status, "open")));
  if (rule !== schedule) await db.update(schedules).set(columnsOf(rule)).where(eq(schedules.id, schedule.id));
  await db
    .update(occurrences)
    .set({
      status: "open",
      settledOn: null,
      claimedBy: await stillHere(at, date.claimedBy),
      ...reopened,
    })
    .where(eq(occurrences.id, closed.id));
}

const ruleColumns = ["anchorDate", "everyN", "everyUnit", "everyKm", "anchorKm", "endsOn"] as const;
const placeInRule = ["seq", "dueOn", "dueKm", "guessOn", "needsDate"] as const;
const saidAbout = ["movedTo", "snoozedUntil", "billedIdr", "claimedBy"] as const;

async function scheduleBack(at: AtHome, plan: Part, dates: Part[]): Promise<void> {
  const { db, home } = at;
  const here = and(eq(schedules.householdId, home.id), eq(schedules.id, plan.id));
  if (plan.isNew) return void (await db.update(schedules).set(bin(true)).where(here));
  const { deletedAt, assigneeId, backupId, ...before } = valuesOf(schedules, plan.before, [
    ...ruleColumns,
    "title",
    "expectedIdr",
    "remindDays",
    "thenWeekly",
    "assigneeId",
    "backupId",
    "deletedAt",
  ]);
  const values = {
    ...before,
    ...(assigneeId !== undefined && { assigneeId: await stillHere(at, assigneeId) }),
    ...(backupId !== undefined && { backupId: await stillHere(at, backupId) }),
    ...(deletedAt !== undefined && bin(deletedAt !== null)),
  };
  if (!Object.hasOwn(plan.before, "rule_version")) {
    if (Object.keys(values).length > 0) await db.update(schedules).set(values).where(here);
    return;
  }

  // The rule of before comes back with exactly its dates. It gets a new number, because the one in between
  // stays with the dates that it had.
  const row = await lockSchedule(at, plan.id);
  if (!row) throw new Refusal("not_found");
  const ruleVersion = row.ruleVersion + 1;
  const own = dates.filter(stood);
  const others = dates.filter((date) => !stood(date)).map((date) => date.id);
  await db
    .update(occurrences)
    .set({ status: "replaced" })
    .where(
      and(
        eq(occurrences.scheduleId, row.id),
        or(eq(occurrences.ruleVersion, row.ruleVersion), inArray(occurrences.id, others)),
        notInArray(
          occurrences.id,
          own.map((date) => date.id),
        ),
      ),
    );
  await db
    .update(schedules)
    .set({ ...values, ruleVersion })
    .where(here);
  for (const { id, before: was } of own) {
    const [date] = await db.select().from(occurrences).where(eq(occurrences.id, id));
    const { claimedBy = date!.claimedBy, ...said } = valuesOf(occurrences, was, [
      ...placeInRule,
      ...saidAbout,
    ]);
    // One that was open under an even older rule keeps its number, or two dates could have the same place.
    const version = was["rule_version"] ?? date!.ruleVersion;
    const place =
      version === plan.before["rule_version"] ? { ruleVersion } : { ruleVersion: Number(version) };
    await db
      .update(occurrences)
      .set({ ...said, ...place, claimedBy: await stillHere(at, claimedBy), status: "open" })
      .where(eq(occurrences.id, id));
  }
  // Time can have passed since then.
  await planDates(db, { ...row, ...values, ruleVersion }, at.today);
}

/** What people said about one date, or the day of a paper that somebody filled in. */
async function dateBack(at: AtHome, date: Part): Promise<void> {
  const columns = Object.hasOwn(date.before, "needs_date") ? [...saidAbout, ...placeInRule] : saidAbout;
  const { claimedBy, ...values } = valuesOf(occurrences, date.before, columns);
  await at.db
    .update(occurrences)
    .set({ ...values, ...(claimedBy !== undefined && { claimedBy: await stillHere(at, claimedBy) }) })
    .where(and(eq(occurrences.householdId, at.home.id), eq(occurrences.id, date.id)));
}

/** Somebody who left does not get a bill again. */
async function stillHere({ db, home }: AtHome, personId: string | null): Promise<string | null> {
  if (personId === null) return null;
  const [found] = await db
    .select({ id: memberships.personId })
    .from(memberships)
    .where(
      and(
        eq(memberships.householdId, home.id),
        eq(memberships.personId, personId),
        isNotNull(memberships.approvedAt),
        isNull(memberships.leftAt),
      ),
    );
  return found?.id ?? null;
}

/** What stood in these columns. The history keeps the names of the database, and the code has its own. */
function valuesOf<Table extends PgTable, Key extends keyof Table["$inferSelect"] & string>(
  table: Table,
  stored: Record<string, unknown>,
  keys: readonly Key[],
): Partial<Pick<Table["$inferSelect"], Key>> {
  const columns = getTableColumns(table);
  const pairs = keys
    .map((key) => [key, columns[key]!.name] as const)
    .filter(([, name]) => Object.hasOwn(stored, name))
    .map(([key, name]) => [key, stored[name]]);
  return Object.fromEntries(pairs) as Partial<Pick<Table["$inferSelect"], Key>>;
}
