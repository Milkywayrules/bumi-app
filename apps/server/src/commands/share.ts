import { copyHome, copyThing, home as homeAnswer, id, limits, placeOfThing, shareThing } from "@app/contract";
import { and, asc, desc, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import type { Db } from "../db/as-person.ts";
import { entries, events, files, households, occurrences, schedules, things } from "../db/tables.ts";
import { Refusal } from "../http/refusal.ts";
import type { DateRow, ScheduleRow } from "../planning.ts";
import {
  type AtHome,
  type Homes,
  inHome,
  mustFit,
  sameVersion,
  thingRow,
  type ThingRow,
  waitForHome,
} from "./at-home.ts";
import { filesMustFit } from "./files.ts";
import { isKept } from "./bin.ts";
import { homesOf, mustFitOneMore, privateSpace } from "./homes.ts";
import { columnsOf } from "./schedules.ts";

const inThing = inHome.extend({ thingId: id });

/** Between "Hanya saya", a shared home and a new one. The rules are in docs/plan/data-model.md, "Private things". */
export function shareCommands({ atHome, open }: Homes) {
  atHome(
    {
      method: "post",
      path: "/things/{thingId}/share",
      name: "shareThing",
      params: inThing,
      body: shareThing,
      answer: placeOfThing,
      refuses: ["not_allowed", "stale", "full", "bin_not_empty"],
    },
    async (at, { params: { thingId }, body }) => {
      const { db, person } = at;
      if (body.keep === "everything" && at.home.isPrivate && (await cameFrom(at, body.to, thingId)))
        return { homeId: body.to, thingId };
      const row = await thingRow(at, thingId, true);
      // What is shared already is not theirs alone to move.
      if (!at.home.isPrivate) throw new Refusal("not_allowed");
      const to = await open(db, person, body.to, true);
      if (to.home.isPrivate) throw new Refusal("not_allowed");
      if (body.keep === "fresh_start") {
        const before = await copyOf(to, body.clientId);
        // A lost answer is asked for again.
        if (before) return { homeId: to.home.id, thingId: before };
        sameVersion(row, body.version);
        const { id: from, kind, template, name } = row;
        const copy = await copyTo(at, to, [
          { from, thing: { clientId: body.clientId, kind, template, name } },
        ]);
        await db.update(things).set({ archivedAt: new Date() }).where(eq(things.id, row.id));
        return { homeId: to.home.id, thingId: copy.get(row.id)! };
      }
      sameVersion(row, body.version);
      if (body.eraseBin) await eraseBinOf(at, row.id);
      try {
        await db.execute(sql`select app.share_thing(${row.id}, ${to.home.id})`);
      } catch (error) {
        const { constraint } = ((error as Error).cause ?? error) as { constraint?: string };
        if (constraint === "bin_not_empty") throw new Refusal("bin_not_empty");
        throw error;
      }
      await mustFit(to, things, limits.things);
      await mustFit(to, schedules, limits.schedules);
      await mustFit(to, entries, limits.entries);
      await filesMustFit(to);
      return { homeId: to.home.id, thingId: row.id };
    },
  );

  atHome(
    {
      method: "post",
      path: "/things/{thingId}/copy",
      name: "copyThing",
      params: inThing,
      body: copyThing,
      answer: placeOfThing,
      refuses: ["not_allowed", "full"],
      alsoWhileClosing: true,
    },
    async (at, { params: { thingId }, body: { clientId } }) => {
      const { db, person, home } = at;
      const row = await thingRow(at, thingId);
      if (home.isPrivate) throw new Refusal("not_allowed");
      const [here] = await db
        .select({ timeZone: households.timeZone })
        .from(households)
        .where(eq(households.id, home.id));
      const to = await open(db, person, await privateSpace(db, person.id, here!.timeZone), true);
      const copy =
        (await copyOf(to, clientId)) ?? (await copyTo(at, to, [wholeCopy(row, clientId)])).get(row.id)!;
      return { homeId: to.home.id, thingId: copy };
    },
  );

  atHome(
    {
      method: "post",
      path: "/copy",
      name: "copyHome",
      params: inHome,
      body: copyHome,
      answer: homeAnswer,
      refuses: ["not_allowed", "full"],
      alsoWhileClosing: true,
      heavy: { perDay: limits.homeCopiesPerDay },
    },
    async (at, { body: { clientId, name, thingIds } }) => {
      const { db, person } = at;
      if (at.home.isPrivate) throw new Refusal("not_allowed");
      // Nobody changes the old home in the middle, and a second request waits for the first.
      await waitForHome(db, at.home.id);
      const [before] = await db
        .select({ homeId: things.householdId })
        .from(things)
        .where(and(eq(things.clientId, clientId), ne(things.householdId, at.home.id)));
      if (before) return (await homesOf(db, person.id, before.homeId))[0]!;
      const rows = await db
        .select()
        .from(things)
        .where(
          and(
            eq(things.householdId, at.home.id),
            inArray(things.id, thingIds),
            isNull(things.deletedAt),
            isNull(things.archivedAt),
          ),
        );
      // The person chose from a page that is old by now.
      if (rows.length < new Set(thingIds).size) throw new Refusal("not_found");
      await mustFitOneMore(db, person.id);
      const { rows: made } = await db.execute<{ id: string }>(
        sql`select app.create_household(${name}, (select time_zone from app.household where id = ${at.home.id})) as id`,
      );
      const to = await open(db, person, id.parse(made[0]?.id), true);
      // The first one carries the id of the request, so that a repeated request finds this home.
      await copyTo(
        at,
        to,
        rows.map((row, nr) => wholeCopy(row, nr === 0 ? clientId : crypto.randomUUID())),
      );
      return (await homesOf(db, person.id, to.home.id))[0]!;
    },
  );
}

/** With what everybody at home could read already, for somebody who lives there. */
const wholeCopy = (
  { id: from, kind, template, name, note, forWhom, details }: ThingRow,
  clientId: string,
): Copy => ({ from, thing: { clientId, kind, template, name, note, forWhom, details } });

/** True when this person moved the thing there already, and only the answer was lost. */
async function cameFrom({ db, person }: AtHome, homeId: string, thingId: string): Promise<boolean> {
  const moved = and(
    eq(events.householdId, homeId),
    eq(events.objectType, "thing"),
    eq(events.objectId, thingId),
    eq(events.personId, person.id),
    sql`${events.after} ->> 'moved' = 'here'`,
  );
  return (await db.$count(events, moved)) > 0;
}

async function copyOf({ db, home }: AtHome, clientId: string): Promise<string | undefined> {
  const [row] = await db
    .select({ id: things.id })
    .from(things)
    .where(and(eq(things.householdId, home.id), eq(things.clientId, clientId)));
  return row?.id;
}

type Copy = {
  from: string;
  thing: Pick<ThingRow, "clientId" | "kind" | "template" | "name"> &
    Partial<Pick<ThingRow, "note" | "forWhom" | "details">>;
};

/** One statement can hold only so many values. */
const inParts = <T>(rows: T[]): T[][] =>
  Array.from({ length: Math.ceil(rows.length / 1000) }, (_, nr) => rows.slice(nr * 1000, (nr + 1) * 1000));

/**
 * Makes things in the other home that go on where these stand, and gives the new id for each old one. What was
 * paid, who does it and their history stay behind. A whole home comes at once, so it asks the database a few
 * times and not once for each thing.
 */
async function copyTo({ db }: AtHome, to: AtHome, copies: Copy[]): Promise<Map<string, string>> {
  const householdId = to.home.id;
  const made = await db
    .insert(things)
    .values(copies.map(({ thing }) => ({ ...thing, householdId })))
    .returning({ id: things.id, clientId: things.clientId });
  await mustFit(to, things, limits.things);
  const idOf = new Map(made.map((row) => [row.clientId, row.id]));
  const newId = new Map(copies.map(({ from, thing }) => [from, idOf.get(thing.clientId)!]));

  const before = await db
    .select()
    .from(schedules)
    .where(and(inArray(schedules.thingId, [...newId.keys()]), isNull(schedules.deletedAt)))
    .orderBy(asc(schedules.id));
  const dates = Map.groupBy(await datesToCopy(db, before), ({ scheduleId }) => scheduleId);
  // Without an open date it is paid for good, and a copy would ask for it once more.
  const going = before
    .filter((schedule) => dates.get(schedule.id)?.some(isOpen))
    .map((schedule) => ({ schedule, clientId: crypto.randomUUID() }));
  const scheduleIds = new Map<string, string>();
  for (const part of inParts(going)) {
    const rows = await db
      .insert(schedules)
      .values(
        part.map(({ schedule, clientId }) => ({
          ...columnsOf(schedule),
          title: schedule.title,
          mode: schedule.mode,
          expectedIdr: schedule.expectedIdr,
          remindDays: schedule.remindDays,
          thenWeekly: schedule.thenWeekly,
          ruleVersion: schedule.ruleVersion,
          template: schedule.template,
          clientId,
          householdId,
          thingId: newId.get(schedule.thingId)!,
        })),
      )
      .returning({ id: schedules.id, clientId: schedules.clientId });
    for (const row of rows) scheduleIds.set(row.clientId, row.id);
  }
  await mustFit(to, schedules, limits.schedules);

  const goingOn = going.flatMap(({ schedule, clientId }) => {
    const all = dates.get(schedule.id)!;
    const ahead = all.filter(isOpen).map(({ guessOn, movedTo, billedIdr, ...date }) => ({
      ...planned(date),
      guessOn,
      movedTo,
      billedIdr,
      status: "open" as const,
    }));
    const scheduleId = scheduleIds.get(clientId)!;
    return [...all.filter((date) => !isOpen(date)).map(closedDay(schedule.mode)), ...ahead].map((date) => ({
      ...date,
      householdId,
      scheduleId,
    }));
  });
  for (const part of inParts(goingOn)) await db.insert(occurrences).values(part);
  return newId;
}

/** The open dates and the last closed one of each schedule. Old ones are not read, because there can be many. */
async function datesToCopy(db: Db, from: ScheduleRow[]): Promise<CopiedDate[]> {
  const ids = from.map((schedule) => schedule.id);
  const open = and(inArray(occurrences.scheduleId, ids), eq(occurrences.status, "open"));
  // Counted first. A bill for every day that nobody pays has hundreds.
  if ((await db.$count(occurrences, open)) > limits.datesCopied)
    throw new Refusal("full", { params: { most: limits.datesCopied } });
  const day = sql`case when ${schedules.mode} in ('from_completion', 'estimated')
    then coalesce(${occurrences.settledOn}, ${occurrences.dueOn}) else ${occurrences.dueOn} end`;
  const closed = await db
    .selectDistinctOn([occurrences.scheduleId], columnsToCopy)
    .from(occurrences)
    .innerJoin(schedules, eq(schedules.id, occurrences.scheduleId))
    .where(
      and(
        inArray(occurrences.scheduleId, ids),
        inArray(occurrences.status, ["done", "skipped"]),
        sql`${day} is not null`,
      ),
    )
    .orderBy(occurrences.scheduleId, sql`${day} desc`, desc(occurrences.id));
  return [...closed, ...(await db.select(columnsToCopy).from(occurrences).where(open))];
}

const columnsToCopy = {
  scheduleId: occurrences.scheduleId,
  ruleVersion: occurrences.ruleVersion,
  seq: occurrences.seq,
  dueOn: occurrences.dueOn,
  dueKm: occurrences.dueKm,
  guessOn: occurrences.guessOn,
  movedTo: occurrences.movedTo,
  needsDate: occurrences.needsDate,
  billedIdr: occurrences.billedIdr,
  settledOn: occurrences.settledOn,
  status: occurrences.status,
};
type CopiedDate = Pick<DateRow, keyof typeof columnsToCopy>;
const isOpen = ({ status }: CopiedDate) => status === "open";

const planned = ({
  ruleVersion,
  seq,
  dueOn,
  dueKm,
  needsDate,
}: Pick<CopiedDate, "ruleVersion" | "seq" | "dueOn" | "dueKm" | "needsDate">) => ({
  ruleVersion,
  seq,
  dueOn,
  dueKm,
  needsDate,
});

/**
 * The day up to which everything is dealt with, or another rule would later add a bill that is paid. It
 * says nothing about a payment, because that stays behind. Upkeep counts from the day of the work, as `plan`
 * does, so there it is that day.
 */
const closedDay = (mode: ScheduleRow["mode"]) => (date: CopiedDate) => ({
  ...planned(date),
  dueOn: mode === "from_completion" || mode === "estimated" ? (date.settledOn ?? date.dueOn) : date.dueOn,
  needsDate: false,
  status: "skipped" as const,
});

/** Erases what somebody threw away under this thing, as "Hapus selamanya" does. */
async function eraseBinOf({ db }: AtHome, thingId: string): Promise<void> {
  const under = [
    ...(await db
      .select({ id: files.id })
      .from(files)
      .leftJoin(entries, eq(entries.id, files.entryId))
      .where(
        and(
          sql`coalesce(${files.thingId}, ${entries.thingId}) = ${thingId}`,
          eq(files.status, "ready"),
          isKept(files),
        ),
      )),
    ...(await db
      .select({ id: entries.id })
      .from(entries)
      .where(and(eq(entries.thingId, thingId), isKept(entries)))),
    ...(await db
      .select({ id: schedules.id })
      .from(schedules)
      .where(and(eq(schedules.thingId, thingId), isKept(schedules)))),
  ];
  for (const one of under) await db.execute(sql`select app.empty_bin(${one.id})`);
}
