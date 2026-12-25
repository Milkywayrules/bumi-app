import { type Day, id, limits, type roles } from "@app/contract";
import { and, eq, exists, isNotNull, isNull, sql } from "drizzle-orm";
import type { Pool } from "pg";
import { z } from "zod";
import { asPerson, type Db } from "../db/as-person.ts";
import { type entries, events, households, memberships, type schedules, things } from "../db/tables.ts";
import type { Asked, Command, commands, In, Person, Shape } from "../http/command.ts";
import { guessDays } from "../kilometres.ts";
import { Refusal } from "../http/refusal.ts";
import { inTurn } from "../http/turns.ts";
import { secondsToWait } from "../sign-in/limit.ts";
import type { Seal } from "../sign-in/seal.ts";
import { dayIn } from "../time.ts";

/** Everything that a command inside a home works with. */
export type AtHome = {
  db: Db;
  person: Pick<Person, "id" | "program">;
  home: { id: string; role: (typeof roles)[number]; isPrivate: boolean };
  /** The day at that home, which decides what is late. */
  today: Day;
};

export const inHome = z.strictObject({ homeId: id });

/**
 * Commands of one home. A home of others looks like one that does not exist, and a home that is
 * closing can only be read.
 */
export function homeCommands(
  { forPerson }: ReturnType<typeof commands>,
  { web, ai, seal }: { web: Pool; ai: Pool; seal: Seal },
  now: () => Date,
) {
  /** Opens one home for one step. A file needs two steps, so that it never holds the database. */
  function enter<T>(
    person: Pick<Person, "id" | "program">,
    homeId: string,
    changes: boolean,
    work: (at: AtHome) => Promise<T>,
  ): Promise<T> {
    return asPerson(
      person.program ? ai : web,
      person.id,
      async (db) => {
        if (changes) await waitForHome(db, homeId);
        const answer = await work(await open(db, person, homeId, changes));
        if (changes) await guessDays(db, homeId);
        return answer;
      },
      person.program?.connectionId,
    );
  }

  /** The home itself, also a second one in the same step. */
  async function open(
    db: Db,
    person: Pick<Person, "id" | "program">,
    homeId: string,
    changes: boolean,
  ): Promise<AtHome> {
    const [found] = await db
      .select({
        personalOf: households.personalOf,
        timeZone: households.timeZone,
        deletedAt: households.deletedAt,
        role: memberships.role,
      })
      .from(households)
      .innerJoin(memberships, eq(memberships.householdId, households.id))
      .where(
        and(
          eq(households.id, homeId),
          eq(memberships.personId, person.id),
          isNotNull(memberships.approvedAt),
          isNull(memberships.leftAt),
        ),
      );
    if (!found) throw new Refusal("not_found");
    if (changes && found.deletedAt) throw new Refusal("home_is_closing");
    const home = { id: homeId, role: found.role, isPrivate: found.personalOf !== null };
    return { db, person, home, today: dayIn(found.timeZone, now()) };
  }

  async function countChange(person: Pick<Person, "id" | "program">): Promise<void> {
    if (person.program) {
      const key = seal("changes by a program", person.program.connectionId);
      const wait = await secondsToWait(ai, key, limits.aiChangesPerHour, 60 * 60);
      if (wait > 0) throw new Refusal("too_many", { params: { seconds: wait } });
    }
    await countDay(seal("changes", person.id), limits.changesPerDay);
  }

  async function countDay(key: string, most: number): Promise<void> {
    const seconds = await secondsToWait(web, key, most, 24 * 60 * 60);
    if (seconds > 0) throw new Refusal("too_many", { params: { seconds } });
  }

  function atHome<Params extends typeof inHome, Search extends Shape, Body, Answer>(
    command: Omit<Command<Params, Search, Body, Answer>, "path"> & {
      path: `/${string}` | "";
      params: Params;
      /** Changes nothing in this home, so it still works while the home is closing. */
      alsoWhileClosing?: boolean;
      /** Much work for the database: a limit of its own, and one after the other for everybody together. */
      heavy?: { perDay: number };
    },
    work: (at: AtHome, asked: Asked<Params, Search, Body> & { person: Person }) => Promise<In<Answer>>,
  ) {
    const { alsoWhileClosing = false, heavy, ...shown } = command;
    const refuses = [...(command.refuses ?? []), "not_found" as const];
    if (command.method !== "get") refuses.push("too_many");
    if (command.method !== "get" && !alsoWhileClosing) refuses.push("home_is_closing");
    forPerson({ ...shown, path: `/api/v1/homes/{homeId}${command.path}`, refuses }, async (person, asked) => {
      const changes = command.method !== "get";
      if (changes) await countChange(person);
      if (heavy) await countDay(seal(command.name, person.id), heavy.perDay);
      const { homeId } = asked.params as z.output<typeof inHome>;
      const run = () =>
        enter(person, homeId, changes && !alsoWhileClosing, async (at) => {
          const answer = await work(at, { ...asked, person });
          const change = changes && (await changeNow(at));
          if (change) asked.c.header("Change-Id", change);
          return answer;
        });
      return heavy ? inTurn(`every ${command.name}`, run, { atOnce: 1, waiting: 10 }) : run();
    });
  }
  return { atHome, enter, open, countChange };
}
export type Homes = ReturnType<typeof homeCommands>;
export type HomeCommands = Homes["atHome"];

/**
 * One change at a time in a home. Each ends with the guesses for the whole home, and two at once would wait for
 * each other, or miss the reading of the other. It comes before any row is held.
 */
export const waitForHome = (db: Db, homeId: string) =>
  db.execute(sql`select pg_advisory_xact_lock(hashtextextended(${homeId}, 0))`);

/** What this command did, so that the page can take it back. Null when nothing is different. */
export async function changeNow({ db, home }: AtHome): Promise<string | null> {
  const [found] = await db
    .select({ id: events.changeId })
    .from(events)
    .where(
      and(
        eq(events.householdId, home.id),
        eq(
          events.changeId,
          sql`pg_current_xact_id_if_assigned()::text || '-' || extract(epoch from now())::text`,
        ),
      ),
    )
    .limit(1);
  return found?.id ?? null;
}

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
