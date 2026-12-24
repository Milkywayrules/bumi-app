import {
  addSchedule,
  changeRule,
  changeSchedule,
  id,
  limits,
  plan,
  read,
  schedule,
  type ScheduleRule,
  scheduleRule,
} from "@app/contract";
import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import type { z } from "zod";
import type { Db } from "../db/as-person.ts";
import { entries, occurrences, schedules } from "../db/tables.ts";
import { Refusal } from "../http/refusal.ts";
import { addDates, datesOf, planDates, type DateRow, type ScheduleRow } from "../planning.ts";
import {
  type AtHome,
  changesOf,
  type HomeCommands,
  inHome,
  mentioned,
  mustFit,
  mustLiveHere,
  notInBin,
  sameVersion,
  thingRow,
} from "./at-home.ts";

const inThing = inHome.extend({ thingId: id });
export const inSchedule = inHome.extend({ scheduleId: id });

export function schedulesCommands(atHome: HomeCommands) {
  atHome(
    {
      method: "post",
      path: "/things/{thingId}/schedules",
      name: "addSchedule",
      params: inThing,
      body: addSchedule,
      answer: schedule,
      refuses: ["full"],
    },
    async (at, { params: { thingId }, body }) => {
      await thingRow(at, thingId);
      return toSchedule(await saveSchedule(at, thingId, body));
    },
  );

  atHome(
    {
      method: "patch",
      path: "/schedules/{scheduleId}",
      name: "changeSchedule",
      params: inSchedule,
      body: changeSchedule,
      answer: schedule,
      refuses: ["stale"],
    },
    async (at, { params: { scheduleId }, body: { version, nextDate, rule: wanted, ...values } }) => {
      const { db } = at;
      const row = sameVersion(await lockSchedule(at, scheduleId), version);
      // After the version, because somebody who left took their name off the schedule.
      await mustLiveHere(at, { assigneeId: values.assigneeId, backupId: values.backupId });
      const newRule = wanted && changedRule(row, wanted);
      const isPaidInPart = await paidInPart(db, row.id);
      if (nextDate) {
        const dates = await datesOf(db, row);
        const seen = sameVersion(
          dates.find((date) => date.id === nextDate.id),
          nextDate.version,
        );
        // Such a date stays where its money is, and the new rule would add the same bill beside it. A bill
        // without a rule has only this one date, which moves.
        if (newRule && row.mode !== "once" && isPaidInPart(seen))
          throw new Refusal("stale", { params: { version: seen.version } });
      }
      const changes = changesOf(row, values);
      if (newRule) {
        await applyRule(at, row, newRule, { isPaidInPart, changes });
      } else if (changes) {
        await db.update(schedules).set(changes).where(eq(schedules.id, row.id));
      }
      const [saved] = await db.select().from(schedules).where(eq(schedules.id, row.id));
      return toSchedule(saved!);
    },
  );
}

/**
 * Puts another rule into force, with its dates. `said` are older dates that people said something about,
 * besides the ones that it replaces.
 */
export async function applyRule(
  { db, today }: Pick<AtHome, "db" | "today">,
  row: ScheduleRow,
  wanted: RuleColumns,
  {
    isPaidInPart,
    changes,
    said = [],
  }: {
    isPaidInPart: (date: DateRow) => boolean;
    /** Everything else that changes in the same step, so that the version goes up once. */
    changes: Partial<ScheduleRow> | null;
    said?: DateRow[];
  },
): Promise<void> {
  const { rule, replace, move } = changeRule(
    row,
    wanted,
    await datesOf(db, row),
    today,
    // The page shows no date that is replaced, so its money would be out of sight.
    isPaidInPart,
  );
  await db
    .update(schedules)
    .set({ ...columnsOf(rule), ...changes })
    .where(eq(schedules.id, row.id));
  const ids = replace.map((date) => date.id);
  if (ids.length > 0)
    await db.update(occurrences).set({ status: "replaced" }).where(inArray(occurrences.id, ids));
  if (move) {
    const { date, to } = move;
    const elsewhere = to.dueOn === date.dueOn ? {} : { movedTo: null, snoozedUntil: null };
    await db
      .update(occurrences)
      .set({ ...to, ...elsewhere })
      .where(eq(occurrences.id, date.id));
  }
  // A new first day can be late already.
  const from = rule.anchorDate === row.anchorDate ? null : rule.anchorDate;
  const planned = plan(rule, await datesOf(db, { ...row, ...rule }), today, from ? { from } : {});
  await addDates(
    db,
    row,
    planned.map((date) => ({ ...date, ...saidAbout(date, [...replace, ...said]) })),
  );
}

/** Which dates have a payment that is not in the bin. */
export async function paidInPart(db: Db, scheduleId: string): Promise<(date: DateRow) => boolean> {
  const rows = await db
    .selectDistinct({ id: occurrences.id })
    .from(occurrences)
    .innerJoin(entries, eq(entries.occurrenceId, occurrences.id))
    .where(and(eq(occurrences.scheduleId, scheduleId), isNull(entries.deletedAt)));
  const ids = new Set(rows.map((row) => row.id));
  return (date) => ids.has(date.id);
}

/** What people said about a date, for the new one on the same day. */
function saidAbout({ dueOn }: { dueOn: string | null }, replaced: DateRow[]): Partial<DateRow> {
  const old = replaced.find((date) => dueOn !== null && date.dueOn === dueOn);
  if (!old) return {};
  const { movedTo, snoozedUntil, billedIdr, claimedBy } = old;
  return { movedTo, snoozedUntil, billedIdr, claimedBy };
}

/** Puts the changes into the rule of now. Null when it stays the same. */
function changedRule(row: ScheduleRow, wanted: object): ReturnType<typeof columnsOf> | null {
  const before = ruleOf(row);
  const changed = read(scheduleRule, { ...before, ...mentioned(wanted) });
  if (!changed.ok) {
    const fields = changed.fields.map(({ path, code }) => ({ path: path ? `rule.${path}` : "rule", code }));
    throw new Refusal("invalid", { fields });
  }
  const same = Object.entries(changed.value).every(
    ([key, value]) => before[key as keyof typeof before] === value,
  );
  return same ? null : columnsOf(changed.value);
}

/** Adds a schedule with its first dates. The second time it gives back the first one. */
export async function saveSchedule(
  at: AtHome,
  thingId: string,
  { rule, ...values }: z.output<typeof addSchedule>,
  path = "",
): Promise<ScheduleRow> {
  const { db, home, today } = at;
  await mustLiveHere(at, { [`${path}assigneeId`]: values.assigneeId, [`${path}backupId`]: values.backupId });
  const [added] = await db
    .insert(schedules)
    .values({ ...values, ...columnsOf(rule), mode: rule.mode, householdId: home.id, thingId })
    .onConflictDoNothing({ target: [schedules.householdId, schedules.clientId] })
    .returning();
  if (added) {
    await mustFit(at, schedules, limits.schedules);
    // Its day is the first that is not paid yet, so it can be late already.
    await planDates(db, added, today, rule.mode === "fixed" ? rule.anchorDate : null);
    return added;
  }
  const [first] = await db
    .select()
    .from(schedules)
    .where(and(eq(schedules.householdId, home.id), eq(schedules.clientId, values.clientId)));
  // The same id for a schedule of something else is a mistake of the client.
  if (first?.thingId !== thingId)
    throw new Refusal("invalid", { fields: [{ path: `${path}clientId`, code: "not_an_option" }] });
  return first;
}

/** Whoever changes a schedule or one of its dates waits here for the one before. */
export async function lockSchedule(
  { db, home }: AtHome,
  scheduleId: string,
): Promise<ScheduleRow | undefined> {
  const [row] = await db
    .select()
    .from(schedules)
    .where(
      and(
        eq(schedules.id, scheduleId),
        eq(schedules.householdId, home.id),
        isNull(schedules.deletedAt),
        notInBin(db, schedules.thingId),
      ),
    )
    .for("update");
  return row;
}

export const schedulesOf = (db: Db, thingId: string): Promise<ScheduleRow[]> =>
  db
    .select()
    .from(schedules)
    .where(and(eq(schedules.thingId, thingId), isNull(schedules.deletedAt)))
    .orderBy(asc(schedules.id));

type RuleColumns = Pick<
  ScheduleRow,
  "anchorDate" | "everyN" | "everyUnit" | "everyKm" | "anchorKm" | "endsOn"
> & { ruleVersion?: number };

/** All columns of a rule, with null for those that its mode does not know. */
export function columnsOf(rule: ScheduleRule | (RuleColumns & { mode: string })): RuleColumns {
  const all: Partial<RuleColumns> = rule;
  return {
    anchorDate: all.anchorDate ?? null,
    everyN: all.everyN ?? null,
    everyUnit: all.everyUnit ?? null,
    everyKm: all.everyKm ?? null,
    anchorKm: all.anchorKm ?? null,
    endsOn: all.endsOn ?? null,
    ...(all.ruleVersion === undefined ? {} : { ruleVersion: all.ruleVersion }),
  };
}

function ruleOf(row: ScheduleRow): ScheduleRule {
  const { mode, anchorDate, everyN, everyUnit, everyKm, anchorKm, endsOn } = row;
  const interval = { mode, anchorDate, everyN, everyUnit };
  switch (mode) {
    case "once":
      return scheduleRule.parse({ mode, anchorDate });
    case "fixed":
      return scheduleRule.parse({ ...interval, endsOn });
    case "from_completion":
      return scheduleRule.parse({ ...interval, everyKm, anchorKm });
    case "from_document":
    case "estimated":
      return scheduleRule.parse(interval);
  }
}

export const toSchedule = (row: ScheduleRow): z.input<typeof schedule> => ({ ...row, rule: ruleOf(row) });
