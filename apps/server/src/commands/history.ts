import { change, changeId, type ChangeKind, changeQuery, page } from "@app/contract";
import { and, desc, eq, gte, inArray, isNotNull, isNull, lt, ne, or, sql } from "drizzle-orm";
import type { z } from "zod";
import { entries, events, files, memberships, occurrences, schedules, things } from "../db/tables.ts";
import { Refusal } from "../http/refusal.ts";
import { type AtHome, type HomeCommands, inHome } from "./at-home.ts";
import { hold, type ObjectType, type Part, stood, takeBack } from "./undo.ts";

const inChange = inHome.extend({ changeId });

/** After this, what was deleted is gone, and older steps would bring back things that nobody remembers. */
const undoDays = 30;
/** Read for one page. The largest change has a few hundred. */
const mostEvents = 2000;

export function historyCommands(atHome: HomeCommands) {
  atHome(
    {
      method: "get",
      path: "/history",
      name: "listHistory",
      programs: true,
      params: inHome,
      search: changeQuery,
      answer: page(change),
    },
    async (at, { search: { after, limit } }) => {
      const { db, home } = at;
      const ours = eq(events.householdId, home.id);
      // From the newest on, so that a long history costs no more than a short one.
      const newest = await db
        .select({ id: events.id, changeId: events.changeId })
        .from(events)
        .where(
          and(
            ours,
            // The dates that the app plans by itself are no news.
            or(isNotNull(events.personId), ne(events.objectType, "occurrence")),
            after ? lt(events.id, after) : undefined,
          ),
        )
        .orderBy(desc(events.id))
        .limit(mostEvents);
      const lastOf = new Map<string, string>();
      for (const row of newest) if (!lastOf.has(row.changeId)) lastOf.set(row.changeId, row.id);
      // Two people at the same moment write between each other, and the page before showed these.
      const known = after
        ? await db
            .selectDistinct({ changeId: events.changeId })
            .from(events)
            .where(and(ours, inArray(events.changeId, [...lastOf.keys()]), gte(events.id, after)))
        : [];
      for (const { changeId: one } of known) lastOf.delete(one);
      const rows = [...lastOf].map(([one, last]) => ({ changeId: one, last }));
      const shown = rows.slice(0, limit);
      const isMore = rows.length > limit || newest.length === mostEvents;
      const told = await tell(
        at,
        shown.map((row) => row.changeId),
      );
      // A change that says nothing to people is left out, so a page can be shorter.
      return {
        // A program cannot take anything back, so it does not hear that it could.
        items: told.map(({ answer }) => (at.person.program ? { ...answer, canUndo: false } : answer)),
        next: isMore ? (shown.at(-1)?.last ?? newest.at(-1)!.id) : null,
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
    (at, { params }) => undo(at, params.changeId),
  );
}

export async function undo(at: AtHome, id: string): Promise<void> {
  const [seen] = await tell(at, [id]);
  if (!seen) throw new Refusal("not_found");
  await hold(at, seen.parts);
  // Again, because somebody could have changed the same while we waited.
  const [now] = await tell(at, [id]);
  if (!now) throw new Refusal("not_found");
  if (!now.answer.canUndo) throw new Refusal(now.isOld ? "stale" : "not_allowed");
  await takeBack(at, now.answer.kind, now.parts);
}

type Told = { answer: z.input<typeof change>; parts: Part[]; isOld: boolean };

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
    // Somebody was told that these are gone for good. The payments of an erased schedule stay, and so does
    // what happened to people, even where it also changed something that is gone.
    const isAboutThings = its !== undefined && !/^(person|role|home)_/.test(meaning.kind);
    const isGoneNow = parts.some((part) => part.type === "entry" && context.isGone(part));
    const isPayment = meaning.kind.startsWith("paid") && parts.some((part) => part.type === "entry");
    if (isAboutThings) {
      if (its.isGone || (isGoneNow && meaning.kind !== "paid")) return [];
      const isRestGone = parts.some((part) => part.type !== "entry" && context.isGone(part));
      if (isRestGone && (isGoneNow || !isPayment)) return [];
    }
    const { at: when, personId, connectionId } = own[0]!;
    const isLatest = parts
      .filter((part) => touches(part, meaning.kind, context))
      .every((part) => context.latest.get(part.id) === one);
    const isUndoable =
      canTakeBack.has(meaning.kind) &&
      when.getTime() > Date.now() - undoDays * 24 * 60 * 60 * 1000 &&
      // What was written before somebody came in is not theirs to bring back.
      when >= context.joinedAt &&
      // Nor what somebody did before they shared it.
      when >= (context.sharedAt.get(its?.id ?? "") ?? when);
    const isHidden =
      (its?.isDeleted && meaning.kind !== "thing_deleted") ||
      (parts.some((part) => context.planOf(part)?.isDeleted) && meaning.kind !== "schedule_deleted");
    const isOld = !isLatest || isHidden || wouldLose(parts, meaning.kind, context);
    return [
      {
        parts,
        isOld: isUndoable && isOld,
        answer: {
          id: one,
          at: when.toISOString(),
          personId,
          byAi: connectionId !== null,
          thing: isAboutThings ? { id: its.id, name: its.name } : null,
          aboutId: null,
          day: null,
          ...meaning,
          amountIdr: isGoneNow ? null : (meaning.amountIdr ?? null),
          canUndo: isUndoable && !isOld,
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
async function contextOf({ db, home, person }: AtHome, rows: (typeof events.$inferSelect)[]) {
  const idsOf = (type: string) => [
    ...new Set(rows.filter((row) => row.objectType === type).map((row) => row.objectId)),
  ];
  const all = [...new Set(rows.map((row) => row.objectId))];
  const latest = await db
    .selectDistinctOn([events.objectId], { objectId: events.objectId, changeId: events.changeId })
    .from(events)
    .where(and(eq(events.householdId, home.id), inArray(events.objectId, all)))
    .orderBy(events.objectId, desc(events.at), desc(events.id));
  const paidDates = rows.flatMap(({ objectType, after }) =>
    objectType === "entry" ? (text((after as Record<string, unknown>)["occurrence_id"]) ?? []) : [],
  );
  const dates = await db
    .select({ id: occurrences.id, scheduleId: occurrences.scheduleId })
    .from(occurrences)
    .where(
      and(
        eq(occurrences.householdId, home.id),
        inArray(occurrences.id, [...idsOf("occurrence"), ...paidDates]),
      ),
    );
  // The history of a program holds nothing about proofs.
  const proofs = person.program
    ? []
    : await db
        .select({
          id: files.id,
          thingId: files.thingId,
          entryId: files.entryId,
          status: files.status,
          isGone: isGone(files),
        })
        .from(files)
        .where(and(eq(files.householdId, home.id), inArray(files.id, idsOf("file"))));
  const logged = await db
    .select({ id: entries.id, thingId: entries.thingId, isGone: isGone(entries) })
    .from(entries)
    .where(
      and(
        eq(entries.householdId, home.id),
        inArray(entries.id, [...idsOf("entry"), ...proofs.flatMap(({ entryId }) => entryId ?? [])]),
      ),
    );
  // Also the other schedules of a thing that is new here, because undoing would take them along.
  const plans = await db
    .select({
      id: schedules.id,
      thingId: schedules.thingId,
      mode: schedules.mode,
      ruleVersion: schedules.ruleVersion,
      isDeleted: sql<boolean>`${schedules.deletedAt} is not null`,
      isGone: isGone(schedules),
    })
    .from(schedules)
    .where(
      and(
        eq(schedules.householdId, home.id),
        or(
          inArray(schedules.id, [...idsOf("schedule"), ...dates.map((date) => date.scheduleId)]),
          inArray(schedules.thingId, idsOf("thing")),
        ),
      ),
    );
  // The dates that undoing must not lose. The untouched ones of a fixed rule can be many, and say nothing.
  const isPaid = sql<boolean>`exists (select from ${entries} where ${entries.occurrenceId} = ${occurrences.id} and ${entries.deletedAt} is null)`;
  const isSaid = sql<boolean>`num_nonnulls(${occurrences.movedTo}, ${occurrences.snoozedUntil}, ${occurrences.billedIdr}, ${occurrences.claimedBy}) > 0`;
  const alive = await db
    .select({
      id: occurrences.id,
      scheduleId: occurrences.scheduleId,
      ruleVersion: occurrences.ruleVersion,
      status: occurrences.status,
      isPaid,
      isSaid,
    })
    .from(occurrences)
    .innerJoin(schedules, eq(schedules.id, occurrences.scheduleId))
    .where(
      and(
        eq(occurrences.householdId, home.id),
        inArray(
          schedules.id,
          plans.map((plan) => plan.id),
        ),
        isNull(schedules.deletedAt),
        ne(occurrences.status, "replaced"),
        or(ne(schedules.mode, "fixed"), ne(occurrences.status, "open"), isPaid, isSaid),
      ),
    );
  const aliveOf = Map.groupBy(alive, (date) => date.scheduleId);
  // What hangs on a thing besides its schedules.
  const used = await db
    .select({ id: things.id })
    .from(things)
    .where(
      and(
        eq(things.householdId, home.id),
        inArray(things.id, idsOf("thing")),
        or(
          sql`exists (select from ${entries} where ${entries.thingId} = ${things.id} and ${entries.deletedAt} is null)`,
          sql`exists (select from ${files} where ${files.thingId} = ${things.id} and ${files.deletedAt} is null)`,
        ),
      ),
    );
  const [me] = await db
    .select({ joinedAt: memberships.joinedAt })
    .from(memberships)
    .where(and(eq(memberships.householdId, home.id), eq(memberships.personId, person.id)));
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
      isGone: isGone(things),
    })
    .from(things)
    .where(
      and(eq(things.householdId, home.id), inArray(things.id, [...new Set(its.flatMap((one) => one ?? []))])),
    );
  const shared = await db
    .select({ id: events.objectId, at: events.at })
    .from(events)
    .where(
      and(
        eq(events.householdId, home.id),
        inArray(
          events.objectId,
          found.map((one) => one.id),
        ),
        sql`${events.after} ->> 'moved' = 'here'`,
      ),
    );
  const planOf = ({ type, id: own }: Part) =>
    scheduleOf.get(type === "schedule" ? own : (dateOf.get(own)?.scheduleId ?? ""));
  return {
    latest: new Map(latest.map((row) => [row.objectId, row.changeId])),
    things: byId(found),
    thingOf,
    planOf,
    scheduleOf,
    datesOf: (planId: string) => aliveOf.get(planId) ?? [],
    plansOf: (thingId: string) => plans.filter((plan) => plan.thingId === thingId && !plan.isDeleted),
    isUsed: (thingId: string) => used.some((one) => one.id === thingId),
    isOfDate: (part: Part) => dateOf.has(text(part.after["occurrence_id"]) ?? ""),
    isProof: (part: Part) => proofOf.get(part.id)?.status === "ready",
    isGone: (part: Part) => {
      if (part.type === "entry") return entryOf.get(part.id)?.isGone === true;
      if (part.type !== "file") return planOf(part)?.isGone === true;
      const proof = proofOf.get(part.id);
      return proof?.isGone === true || entryOf.get(proof?.entryId ?? "")?.isGone === true;
    },
    isPrivate: home.isPrivate,
    joinedAt: me!.joinedAt,
    sharedAt: new Map(shared.map((one) => [one.id, one.at])),
  };
}

/** Erased, or 30 days in the bin. */
const isGone = ({ deletedAt }: typeof things | typeof schedules | typeof entries | typeof files) =>
  sql<boolean>`${deletedAt} is not null and ${deletedAt} < now() - interval '30 days'`;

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

  // Nobody made the private space on purpose, so it is no news.
  const [house] = context.isPrivate ? [] : of("household");
  if (house?.isNew) return { kind: "home_added" };
  for (const person of of("membership")) {
    const aboutId = person.id;
    // Somebody who only asks to come in, or was never let in, is no news for everybody.
    if (has(person, "left_at"))
      return has(person, "was_home_until") && person.after["left_at"] !== null
        ? { kind: "person_left", aboutId }
        : null;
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
    // Out of the private space. There it is just gone, and here everybody hears of it.
    if (thing.after["moved"] === "away") return null;
    if (thing.after["moved"] === "here") return { kind: "thing_shared" };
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
    if (
      columns.includes("assignee_id") &&
      columns.every((column) => ["assignee_id", "backup_id"].includes(column))
    )
      return { kind: "in_charge_changed", aboutId: text(plan.after["assignee_id"]) };
    return { kind: "schedule_changed" };
  }
  if (entry) {
    const bin = binned(entry);
    if (bin) return { kind: `entry_${bin}` };
    const amountIdr = amount(entry.after["amount_idr"]);
    // Its schedule was erased, and that is all that happened to it.
    if (Object.keys(entry.before).every((column) => column === "occurrence_id") && !entry.isNew) return null;
    if (!entry.isNew) return { kind: "entry_changed", amountIdr };
    return { kind: context.isOfDate(entry) ? "paid_in_part" : "entry_added", amountIdr };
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

/** Whether the next date counts from the day when the last one was done. */
const isCounted = (mode: string | undefined) => mode !== "fixed" && mode !== "once";

/**
 * Whether undoing changes this row. The next dates of a fixed rule stay as they are, so somebody can have
 * changed them since. Everywhere else a new date goes away.
 */
const touches = (part: Part, kind: ChangeKind, context: Context) =>
  part.type !== "occurrence" ||
  !part.isNew ||
  !((kind === "paid" || kind === "skipped") && !isCounted(context.planOf(part)?.mode));

/** Whether money, or something that people did later, would go out of sight. Nobody was asked about that. */
function wouldLose(parts: Part[], kind: ChangeKind, context: Context): boolean {
  type Shown = ReturnType<Context["datesOf"]>[number];
  const known = new Set(parts.map((part) => part.id));
  // Something later on a date of this change is seen in the history itself.
  const isDealtWith = (date: Shown) =>
    date.isPaid || (!known.has(date.id) && (date.status !== "open" || date.isSaid));
  const ids = (type: ObjectType) => parts.filter((part) => part.type === type).map((part) => part.id);
  const own = new Set(parts.filter(stood).map((part) => part.id));
  switch (kind) {
    case "thing_added":
      return ids("thing").some(
        (one) =>
          context.isUsed(one) ||
          context
            .plansOf(one)
            .some((plan) => !ids("schedule").includes(plan.id) || context.datesOf(plan.id).some(isDealtWith)),
      );
    case "schedule_added":
      return ids("schedule").some((one) => context.datesOf(one).some(isDealtWith));
    case "schedule_changed":
      // Another name or amount leaves the dates alone.
      return parts.some(
        (part) =>
          part.type === "schedule" &&
          Object.hasOwn(part.before, "rule_version") &&
          (datesOfRule(part.id, own, context).some(isDealtWith) ||
            // A bill with one day would ask twice.
            (context.planOf(part)?.mode === "once" &&
              context.datesOf(part.id).some((date) => date.status === "open" && !known.has(date.id)))),
      );
    case "date_given":
      return ids("schedule").some((one) =>
        context.datesOf(one).some((date) => own.has(date.id) && date.isPaid),
      );
    case "paid":
    case "skipped": {
      const plan = context.planOf(parts.find((part) => part.type === "occurrence" && !part.isNew)!)!;
      if (plan.mode === "fixed") return false;
      const open = context.datesOf(plan.id).filter((date) => date.status === "open");
      // A bill with one day got a new one since. That day would never ask again.
      return open.some((date) => plan.mode === "once" || date.isPaid);
    }
    default:
      return false;
  }
}

/** The dates that stand there only because of the newest rule. */
function datesOfRule(planId: string, own: Set<string>, context: Context) {
  const version = context.scheduleOf.get(planId)?.ruleVersion;
  return context.datesOf(planId).filter((date) => date.ruleVersion === version && !own.has(date.id));
}
