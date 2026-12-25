import { type Day, id, limits, type roles } from "@app/contract";
import { and, eq, sql } from "drizzle-orm";
import type { Pool } from "pg";
import { z } from "zod";
import { asPerson, type Db } from "../db/as-person.ts";
import { livesThere } from "../db/conditions.ts";
import { events, households, memberships } from "../db/tables.ts";
import type { Asked, Command, commands, In, Person, Shape } from "../http/command.ts";
import { guessDays } from "../kilometres.ts";
import { Refusal } from "../http/refusal.ts";
import { inTurn } from "../http/turns.ts";
import { day, hour, mustBeFew } from "../sign-in/limit.ts";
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
      .where(and(eq(households.id, homeId), eq(memberships.personId, person.id), livesThere));
    if (!found) throw new Refusal("not_found");
    if (changes && found.deletedAt) throw new Refusal("home_is_closing");
    const home = { id: homeId, role: found.role, isPrivate: found.personalOf !== null };
    return { db, person, home, today: dayIn(found.timeZone, now()) };
  }

  async function countChange(person: Pick<Person, "id" | "program">): Promise<void> {
    if (person.program) {
      const key = seal("changes by a program", person.program.connectionId);
      await mustBeFew(ai, key, limits.aiChangesPerHour, hour);
    }
    await mustBeFew(web, seal("changes", person.id), limits.changesPerDay, day);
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
      if (heavy) await mustBeFew(web, seal(command.name, person.id), heavy.perDay, day);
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
