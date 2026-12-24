import { change, changeId, type ChangeKind, changeQuery, page, undo } from "@app/contract";
import { and, desc, eq, getTableColumns, inArray, isNotNull, isNull, lt, ne, or, sql } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";
import type { z } from "zod";
import { entries, events, files, memberships, occurrences, schedules, things } from "../db/tables.ts";
import { Refusal } from "../http/refusal.ts";
import type { DateRow, ScheduleRow } from "../planning.ts";
import { type AtHome, type HomeCommands, inHome } from "./at-home.ts";
import { applyRule, columnsOf, lockSchedule, paidInPart } from "./schedules.ts";

const inChange = inHome.extend({ changeId });

/** After this, what was deleted is gone, and older steps would bring back things that nobody remembers. */
const undoDays = 30;

export function historyCommands(atHome: HomeCommands) {
  atHome(
    {
      method: "get",
      path: "/history",
      name: "listHistory",
      params: inHome,
      search: changeQuery,
      answer: page(change),
    },
    async (at, { search: { after, limit } }) => {
      const last = sql<string>`max(${events.id}::text)`;
      const rows = await at.db
        .select({ changeId: events.changeId, last })
        .from(events)
        .where(
          and(
            eq(events.householdId, at.home.id),
            // The dates that the app plans by itself are no news.
            or(isNotNull(events.personId), ne(events.objectType, "occurrence")),
          ),
        )
        .groupBy(events.changeId)
        .having(after ? lt(last, after) : undefined)
        .orderBy(desc(last))
        .limit(limit + 1);
      const shown = rows.slice(0, limit);
      const told = await tell(
        at,
        shown.map((row) => row.changeId),
      );
      // A change that says nothing to people is left out, so a page can be shorter.
      return {
        items: told.map(({ answer }) => answer),
        next: rows.length > limit ? shown.at(-1)!.last : null,
      };
    },
  );

  atHome(
    {
      method: "post",
      path: "/history/{changeId}/undo",
      name: "undoChange",
      params: inChange,
      refuses: ["stale", "not_allowed"],
    },
    async (at, { params }) => {
      const [seen] = await tell(at, [params.changeId]);
      if (!seen) throw new Refusal("not_found");
      await hold(at, seen.parts);
      // Again, because somebody could have changed the same while we waited.
      const [now] = await tell(at, [params.changeId]);
      if (!now) throw new Refusal("not_found");
      if (!now.answer.canUndo) throw new Refusal(now.isLatest ? "not_allowed" : "stale");
      await takeBack(at, now.answer.kind, now.parts);
    },
  );
}

type ObjectType = "thing" | "schedule" | "occurrence" | "entry" | "file";

/** What one change did to one row: the columns as they were before it, and as they were after it. */
type Part = {
  type: string;
  id: string;
  isNew: boolean;
  before: Record<string, unknown>;
  after: Record<string, unknown>;
};

type Told = { answer: z.input<typeof change>; parts: Part[]; isLatest: boolean };

/** Reads changes as a person would tell them, in the order of the ids. */
async function tell(at: AtHome, ids: string[]): Promise<Told[]> {
  const { db, home } = at;
  if (ids.length === 0) return [];
  const rows = await db
    .select()
    .from(events)
    .where(and(eq(events.householdId, home.id), inArray(events.changeId, ids)))
    .orderBy(events.id);
  const changes = Map.groupBy(rows, (row) => row.changeId);
  const context = await contextOf(at, rows);
  return ids.flatMap((one) => {
    const own = changes.get(one);
    if (!own) return [];
    const parts = partsOf(own);
    const meaning = meaningOf(parts, context);
    if (!meaning) return [];
    const thingIds = new Set(parts.flatMap((part) => context.thingOf(part) ?? []));
    const its = thingIds.size > 0 ? context.things.get([...thingIds][0]!) : undefined;
    // Somebody was told that it is gone for good.
    if (its?.isGone) return [];
    const { at: when, personId, connectionId } = own[0]!;
    const isLatest = parts
      .filter((part) => touches(part, meaning.kind, context))
      .every((part) => context.latest.get(part.id) === one);
    const isFresh = when.getTime() > Date.now() - undoDays * 24 * 60 * 60 * 1000;
    const isHidden =
      (its?.isDeleted && meaning.kind !== "thing_deleted") ||
      (parts.some((part) => context.isUnderDeletedSchedule(part)) && meaning.kind !== "schedule_deleted");
    return [
      {
        parts,
        isLatest,
        answer: {
          id: one,
          at: when.toISOString(),
          personId,
          byAi: connectionId !== null,
          thing: its ? { id: its.id, name: its.name } : null,
          aboutId: null,
          amountIdr: null,
          day: null,
          ...meaning,
          canUndo: isLatest && isFresh && !isHidden && canTakeBack.has(meaning.kind),
        },
      },
    ];
  });
}

/** One command can change a row more than once. Together that is one step. */
function partsOf(rows: (typeof events.$inferSelect)[]): Part[] {
  const parts = new Map<string, Part>();
  for (const { objectType: type, objectId, action, before, after } of rows) {
    const part = parts.get(objectId) ?? { type, id: objectId, isNew: false, before: {}, after: {} };
    parts.set(objectId, part);
    part.isNew ||= action === "insert";
    part.before = { ...(before as object), ...part.before };
    part.after = { ...part.after, ...(after as object) };
  }
  return [...parts.values()];
}

type Context = Awaited<ReturnType<typeof contextOf>>;

/** What stands around these rows now: their things, their schedules and the last change of each. */
async function contextOf({ db, home }: AtHome, rows: (typeof events.$inferSelect)[]) {
  const idsOf = (type: string) => [
    ...new Set(rows.filter((row) => row.objectType === type).map((row) => row.objectId)),
  ];
  const all = [...new Set(rows.map((row) => row.objectId))];
  const latest = await db
    .selectDistinctOn([events.objectId], { objectId: events.objectId, changeId: events.changeId })
    .from(events)
    .where(and(eq(events.householdId, home.id), inArray(events.objectId, all)))
    .orderBy(events.objectId, desc(events.at), desc(events.id));
  const dates = await db
    .select({ id: occurrences.id, scheduleId: occurrences.scheduleId })
    .from(occurrences)
    .where(inArray(occurrences.id, idsOf("occurrence")));
  const proofs = await db
    .select({ id: files.id, thingId: files.thingId, entryId: files.entryId, status: files.status })
    .from(files)
    .where(inArray(files.id, idsOf("file")));
  const logged = await db
    .select({ id: entries.id, thingId: entries.thingId })
    .from(entries)
    .where(inArray(entries.id, [...idsOf("entry"), ...proofs.flatMap(({ entryId }) => entryId ?? [])]));
  const plans = await db
    .select({
      id: schedules.id,
      thingId: schedules.thingId,
      mode: schedules.mode,
      isDeleted: sql<boolean>`${schedules.deletedAt} is not null`,
    })
    .from(schedules)
    .where(inArray(schedules.id, [...idsOf("schedule"), ...dates.map((date) => date.scheduleId)]));
  const [dateOf, proofOf, entryOf, scheduleOf] = [byId(dates), byId(proofs), byId(logged), byId(plans)];
  const thingOf = ({ type, id: own }: Part): string | null | undefined => {
    if (type === "thing") return own;
    if (type === "schedule") return scheduleOf.get(own)?.thingId;
    if (type === "occurrence") return scheduleOf.get(dateOf.get(own)?.scheduleId ?? "")?.thingId;
    if (type === "entry") return entryOf.get(own)?.thingId;
    const proof = proofOf.get(own);
    return proof?.thingId ?? entryOf.get(proof?.entryId ?? "")?.thingId;
  };
  const its = rows.map(({ objectType: type, objectId }) =>
    thingOf({ type, id: objectId, isNew: false, before: {}, after: {} }),
  );
  const found = await db
    .select({
      id: things.id,
      name: things.name,
      isDeleted: sql<boolean>`${things.deletedAt} is not null`,
      isGone: sql<boolean>`${things.deletedAt} is not null and ${things.deletedAt} < now() - interval '30 days'`,
    })
    .from(things)
    .where(inArray(things.id, [...new Set(its.flatMap((one) => one ?? []))]));
  const planOf = ({ type, id: own }: Part) =>
    scheduleOf.get(type === "schedule" ? own : (dateOf.get(own)?.scheduleId ?? ""));
  return {
    latest: new Map(latest.map((row) => [row.objectId, row.changeId])),
    things: byId(found),
    thingOf,
    modeOf: (part: Part) => planOf(part)?.mode,
    isUnderDeletedSchedule: (part: Part) => planOf(part)?.isDeleted === true,
    isProof: (part: Part) => proofOf.get(part.id)?.status === "ready",
  };
}

const byId = <Row extends { id: string }>(rows: Row[]) => new Map(rows.map((row) => [row.id, row]));

type Meaning = Pick<z.input<typeof change>, "kind"> &
  Partial<Pick<z.input<typeof change>, "aboutId" | "amountIdr" | "day">>;

const has = (part: Part, column: string) => Object.hasOwn(part.before, column);
/** Into the bin, out of it, or neither. */
const binned = (part: Part) =>
  part.isNew || !has(part, "deleted_at") ? null : part.after["deleted_at"] === null ? "restored" : "deleted";

const text = (value: unknown) => (typeof value === "string" ? value : null);

const amount = (value: unknown) => (typeof value === "number" ? value : null);

/** The one thing that a person would say about a change. Null when there is nothing to say. */
function meaningOf(parts: Part[], context: Context): Meaning | null {
  const of = (type: string) => parts.filter((part) => part.type === type);

  const [house] = of("household");
  if (house?.isNew) return { kind: "home_added" };
  for (const person of of("membership")) {
    const aboutId = person.id;
    if (has(person, "left_at") && person.after["left_at"] !== null)
      // Somebody who only asked to come in was never here.
      return person.before["approved_at"] === null && person.after["approved_at"] === null
        ? null
        : { kind: "person_left", aboutId };
    if (has(person, "approved_at") && person.after["approved_at"] !== null)
      return { kind: "person_joined", aboutId };
    if (has(person, "role")) return { kind: "role_changed", aboutId };
  }
  if (house) {
    if (has(house, "deleted_at"))
      return { kind: house.after["deleted_at"] === null ? "home_reopened" : "home_closing" };
    return has(house, "name") || has(house, "time_zone") ? { kind: "home_changed" } : null;
  }

  const [thing] = of("thing");
  if (thing) {
    const bin = binned(thing);
    if (bin) return { kind: `thing_${bin}` };
    if (thing.isNew) return { kind: "thing_added" };
    if (has(thing, "archived_at"))
      return { kind: thing.after["archived_at"] === null ? "thing_unarchived" : "thing_archived" };
    return { kind: "thing_changed" };
  }

  const [entry] = of("entry");
  const dates = of("occurrence");
  const closed = dates.find(
    (date) => !date.isNew && ["done", "skipped"].includes(String(date.after["status"])),
  );
  if (closed)
    return closed.after["status"] === "skipped"
      ? { kind: "skipped" }
      : {
          kind: "paid",
          amountIdr: amount(entry?.after["amount_idr"]),
          day: text(closed.after["settled_on"]),
        };
  if (dates.some((date) => ["done", "skipped"].includes(String(date.before["status"]))))
    return { kind: "reopened" };

  const [plan] = of("schedule");
  if (plan) {
    const bin = binned(plan);
    if (bin) return { kind: `schedule_${bin}` };
    if (plan.isNew) return { kind: "schedule_added" };
    const columns = Object.keys(plan.before);
    if (dates.some((date) => date.before["needs_date"] === true))
      return { kind: "date_given", day: text(plan.after["anchor_date"]) };
    if (columns.every((column) => ["assignee_id", "backup_id"].includes(column)))
      return { kind: "in_charge_changed", aboutId: text(plan.after["assignee_id"]) };
    return { kind: "schedule_changed" };
  }
  if (entry) {
    const bin = binned(entry);
    if (bin) return { kind: `entry_${bin}` };
    const amountIdr = amount(entry.after["amount_idr"]);
    if (!entry.isNew) return { kind: "entry_changed", amountIdr };
    return { kind: entry.after["occurrence_id"] ? "paid_in_part" : "entry_added", amountIdr };
  }
  const date = dates.find((one) => !one.isNew);
  if (date) {
    if (has(date, "moved_to")) return { kind: "moved", day: text(date.after["moved_to"]) };
    if (has(date, "snoozed_until")) return { kind: "snoozed", day: text(date.after["snoozed_until"]) };
    if (has(date, "claimed_by")) return { kind: date.after["claimed_by"] === null ? "released" : "claimed" };
    if (has(date, "billed_idr")) return { kind: "bill_changed", amountIdr: amount(date.after["billed_idr"]) };
  }
  const [proof] = of("file");
  // One that never arrived, or that we refused, was never a proof.
  if (!proof || !context.isProof(proof)) return null;
  const bin = binned(proof);
  if (bin) return { kind: `proof_${bin}` };
  return proof.after["status"] === "ready" && !proof.isNew ? { kind: "proof_added" } : null;
}

const canTakeBack: ReadonlySet<ChangeKind> = new Set([
  "thing_added",
  "thing_changed",
  "thing_archived",
  "thing_unarchived",
  "thing_deleted",
  "thing_restored",
  "schedule_added",
  "schedule_changed",
  "schedule_deleted",
  "schedule_restored",
  "in_charge_changed",
  "paid",
  "paid_in_part",
  "skipped",
  "moved",
  "snoozed",
  "claimed",
  "released",
  "date_given",
  "bill_changed",
  "entry_added",
  "entry_changed",
  "entry_deleted",
  "entry_restored",
  "proof_added",
  "proof_deleted",
  "proof_restored",
]);

const isCounted = (mode: ScheduleRow["mode"] | undefined) => mode !== "fixed" && mode !== "once";

/**
 * Whether undoing changes this row. The next dates of a fixed rule stay as they are, so somebody can have
 * changed them since. Where the next date counts from this one, it goes away.
 */
const touches = (part: Part, kind: ChangeKind, context: Context) =>
  part.type !== "occurrence" ||
  !part.isNew ||
  ((kind === "paid" || kind === "skipped") && isCounted(context.modeOf(part)));

/** Nobody else changes these rows until this command is done. Schedules go first, as in every command. */
async function hold(at: AtHome, parts: Part[]): Promise<void> {
  const { db, home } = at;
  const idsOf = (type: ObjectType) => parts.filter((part) => part.type === type).map((part) => part.id);
  const dates = idsOf("occurrence");
  const plans = await db
    .select({ id: occurrences.scheduleId })
    .from(occurrences)
    .where(inArray(occurrences.id, dates));
  const held = { thing: idsOf("thing"), schedule: [...idsOf("schedule"), ...plans.map((plan) => plan.id)] };
  for (const [table, ids] of [
    [things, held.thing],
    [schedules, [...new Set(held.schedule)]],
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

async function takeBack(at: AtHome, kind: ChangeKind, parts: Part[]): Promise<void> {
  const { db } = at;
  const of = (type: ObjectType) => parts.filter((part) => part.type === type);
  for (const thing of of("thing")) {
    if (thing.isNew) return void (await db.update(things).set(bin(true)).where(eq(things.id, thing.id)));
    const { archivedAt, deletedAt, ...values } = valuesOf(things, thing.before);
    const when = {
      ...(archivedAt !== undefined && { archivedAt: archivedAt === null ? null : new Date() }),
      ...(deletedAt !== undefined && bin(deletedAt !== null)),
    };
    await db
      .update(things)
      .set({ ...values, ...when })
      .where(eq(things.id, thing.id));
  }
  for (const entry of of("entry")) {
    const { deletedAt, ...values } = valuesOf(entries, entry.before);
    const set = entry.isNew
      ? bin(true)
      : { ...values, ...(deletedAt !== undefined && bin(deletedAt !== null)) };
    await db.update(entries).set(set).where(eq(entries.id, entry.id));
  }
  for (const proof of of("file"))
    await db
      .update(files)
      .set(bin(kind !== "proof_deleted"))
      .where(eq(files.id, proof.id));
  if (kind === "paid" || kind === "skipped") return reopen(at, parts);
  for (const plan of of("schedule")) await scheduleBack(at, kind, plan, of("occurrence"));
  for (const date of of("occurrence")) if (!date.isNew) await dateBack(at, date);
}

/** The date asks again. Where the next one counted from it, that one goes away. */
async function reopen(at: AtHome, parts: Part[]): Promise<void> {
  const { db } = at;
  const dates = parts.filter((part) => part.type === "occurrence");
  const closed = dates.find((date) => !date.isNew && date.before["status"] === "open")!;
  const [date] = await db.select().from(occurrences).where(eq(occurrences.id, closed.id));
  const schedule = date && (await lockSchedule(at, date.scheduleId));
  if (!schedule) throw new Refusal("not_found");
  const plan = parts.find((part) => part.type === "schedule");
  const before: Partial<ScheduleRow> = plan ? valuesOf(schedules, plan.before) : {};
  const { rule, reopened, replaceNext } = undo(schedule, { ...schedule, ...before });

  // A bill with one day has one open date. A new day after it was paid can have added another.
  const others = await db
    .select()
    .from(occurrences)
    .where(
      and(
        eq(occurrences.scheduleId, schedule.id),
        eq(occurrences.status, "open"),
        ne(occurrences.id, closed.id),
      ),
    );
  const next = replaceNext || schedule.mode === "once" ? others : [];
  const isPaidInPart = await paidInPart(db, schedule.id);
  // Its money would be out of sight.
  if (next.some(isPaidInPart)) throw new Refusal("stale");
  if (next.length > 0)
    await db
      .update(occurrences)
      .set({ status: "replaced" })
      .where(
        inArray(
          occurrences.id,
          next.map((one) => one.id),
        ),
      );
  if (rule !== schedule) await db.update(schedules).set(columnsOf(rule)).where(eq(schedules.id, schedule.id));
  await db
    .update(occurrences)
    .set({ status: "open", settledOn: null, ...reopened })
    .where(eq(occurrences.id, closed.id));
}

const ruleColumns = ["anchorDate", "everyN", "everyUnit", "everyKm", "anchorKm", "endsOn"] as const;

async function scheduleBack(at: AtHome, kind: ChangeKind, plan: Part, dates: Part[]): Promise<void> {
  const { db } = at;
  const here = eq(schedules.id, plan.id);
  if (plan.isNew) return void (await db.update(schedules).set(bin(true)).where(here));
  const { deletedAt, ruleVersion, ...before } = valuesOf(schedules, plan.before);
  const values = {
    ...before,
    ...(before.assigneeId && { assigneeId: await stillHere(at, before.assigneeId) }),
    ...(before.backupId && { backupId: await stillHere(at, before.backupId) }),
    ...(deletedAt !== undefined && bin(deletedAt !== null)),
  };
  if (ruleVersion !== undefined && kind === "schedule_changed") {
    const row = await lockSchedule(at, plan.id);
    if (!row) throw new Refusal("not_found");
    const replaced = dates.filter((date) => date.after["status"] === "replaced").map((date) => date.id);
    const said: DateRow[] = await db.select().from(occurrences).where(inArray(occurrences.id, replaced));
    const isPaidInPart = await paidInPart(db, row.id);
    const rule = columnsOf({ ...row, ...before });
    for (const column of ruleColumns) delete values[column];
    return applyRule(at, row, rule, { isPaidInPart, changes: values, said });
  }
  if (Object.keys(values).length > 0) await db.update(schedules).set(values).where(here);
}

/** What people said about one date. Its place in the rule comes from the rule. */
async function dateBack(at: AtHome, date: Part): Promise<void> {
  const { movedTo, snoozedUntil, billedIdr, claimedBy, dueOn, needsDate } = valuesOf(
    occurrences,
    date.before,
  );
  if (date.after["status"] === "replaced") return;
  const values: Partial<DateRow> = {
    ...(movedTo !== undefined && { movedTo }),
    ...(snoozedUntil !== undefined && { snoozedUntil }),
    ...(billedIdr !== undefined && { billedIdr }),
    ...(claimedBy !== undefined && { claimedBy: claimedBy && (await stillHere(at, claimedBy)) }),
    // The paper has no day again.
    ...(needsDate && { needsDate, dueOn: dueOn ?? null }),
  };
  if (Object.keys(values).length > 0)
    await at.db.update(occurrences).set(values).where(eq(occurrences.id, date.id));
}

/** Somebody who left does not get a bill again. */
async function stillHere({ db, home }: AtHome, personId: string): Promise<string | null> {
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

/** The history keeps the names of the database, and the code has its own. What a row never gives back is left out. */
function valuesOf<Table extends PgTable>(
  table: Table,
  stored: Record<string, unknown>,
): Partial<Table["$inferSelect"]> {
  const pairs = Object.entries(getTableColumns(table))
    .filter(([key, column]) => Object.hasOwn(stored, column.name) && !fixed.has(key))
    .map(([key, column]) => [key, stored[column.name]]);
  return Object.fromEntries(pairs) as Partial<Table["$inferSelect"]>;
}
const fixed = new Set(["version", "settledBy", "status"]);
