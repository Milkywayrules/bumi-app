import { copyHome, copyThing, home as homeAnswer, id, limits, placeOfThing, shareThing } from "@app/contract";
import { and, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import { entries, events, files, households, schedules, things } from "../db/tables.ts";
import { Refusal } from "../http/refusal.ts";
import { addDates, type DateRow, datesOf, type ScheduleRow } from "../planning.ts";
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
import { columnsOf, schedulesOf } from "./schedules.ts";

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
        const copy = await copyTo(at, to, row, body.clientId);
        await db.update(things).set({ archivedAt: new Date() }).where(eq(things.id, row.id));
        return { homeId: to.home.id, thingId: copy };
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
      const copy = (await copyOf(to, clientId)) ?? (await copyTo(at, to, row, clientId, alongWith(row)));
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
      for (const [nr, row] of rows.entries())
        await copyTo(at, to, row, nr === 0 ? clientId : crypto.randomUUID(), alongWith(row));
      return (await homesOf(db, person.id, to.home.id))[0]!;
    },
  );
}

/** What everybody at home could read already, so it goes along for somebody who lives there. */
const alongWith = ({ note, forWhom, details }: ThingRow) => ({ note, forWhom, details });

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

/**
 * Makes a thing in the other home that goes on where this one stands. What was paid, who does it and its
 * history stay behind.
 */
async function copyTo(
  { db }: AtHome,
  to: AtHome,
  { kind, template, name, id: from }: ThingRow,
  clientId: string,
  more: Partial<Pick<ThingRow, "note" | "forWhom" | "details">> = {},
): Promise<string> {
  const householdId = to.home.id;
  const [thing] = await db
    .insert(things)
    .values({ clientId, kind, template, name, ...more, householdId })
    .returning({ id: things.id });
  await mustFit(to, things, limits.things);
  for (const schedule of await schedulesOf(db, from)) {
    const dates = await datesOf(db, schedule);
    const ahead = dates.filter(({ status }) => status === "open");
    // Paid for good, and a copy would ask for it once more.
    if (ahead.length === 0) continue;
    const { title, mode, expectedIdr, remindDays, thenWeekly, ruleVersion } = schedule;
    const [copy] = await db
      .insert(schedules)
      .values({
        ...columnsOf(schedule),
        title,
        mode,
        expectedIdr,
        remindDays,
        thenWeekly,
        ruleVersion,
        template: schedule.template,
        clientId: crypto.randomUUID(),
        householdId,
        thingId: thing!.id,
      })
      .returning();
    await addDates(db, copy!, [
      ...lastClosed(schedule.mode, dates),
      ...ahead.map(({ guessOn, movedTo, billedIdr, ...date }) => ({
        ...planned(date),
        guessOn,
        movedTo,
        billedIdr,
      })),
    ]);
  }
  await mustFit(to, schedules, limits.schedules);
  return thing!.id;
}

const planned = ({
  ruleVersion,
  seq,
  dueOn,
  dueKm,
  needsDate,
}: Omit<DateRow, "guessOn" | "movedTo" | "billedIdr">) => ({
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
function lastClosed(mode: ScheduleRow["mode"], dates: DateRow[]) {
  const fromTheWork = mode === "from_completion" || mode === "estimated";
  const closed = dates
    .filter(({ status }) => status === "done" || status === "skipped")
    .map((date) => (fromTheWork ? { ...date, dueOn: date.settledOn ?? date.dueOn } : date))
    .filter(({ dueOn }) => dueOn !== null)
    .toSorted((a, b) => a.dueOn!.localeCompare(b.dueOn!));
  return closed.slice(-1).map((date) => ({ ...planned(date), needsDate: false, status: "skipped" as const }));
}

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
