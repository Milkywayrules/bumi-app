import {
  addHome,
  changeHome,
  home,
  homesOfPerson,
  id,
  limits,
  listOf,
  member,
  openPrivateSpace,
} from "@app/contract";
import { and, asc, eq, isNotNull, isNull, or, sql } from "drizzle-orm";
import type { Pool } from "pg";
import type { z } from "zod";
import { asPerson, type Db } from "../db/as-person.ts";
import { households, memberships, people } from "../db/tables.ts";
import type { commands } from "../http/command.ts";
import { Refusal } from "../http/refusal.ts";
import { type HomeCommands, changesOf, inHome, sameVersion } from "./at-home.ts";

export function homesCommands({ forPerson }: ReturnType<typeof commands>, atHome: HomeCommands, web: Pool) {
  forPerson({ method: "get", path: "/api/v1/homes", name: "listHomes", answer: homesOfPerson }, (person) =>
    asPerson(web, person.id, async (db) => {
      const waiting = await db.execute<Named>(sql`select id, name from app.waiting_homes()`);
      return { items: await homesOf(db, person.id), waiting: waiting.rows };
    }),
  );

  forPerson(
    {
      method: "post",
      path: "/api/v1/homes",
      name: "addHome",
      body: addHome,
      answer: home,
      refuses: ["full"],
    },
    (person, { body }) =>
      asPerson(web, person.id, async (db) => {
        await mustFitOneMore(db, person.id);
        const { rows } = await db.execute<{ id: string }>(
          sql`select app.create_household(${body.name}, ${body.timeZone}) as id`,
        );
        return (await homesOf(db, person.id, id.parse(rows[0]?.id)))[0]!;
      }),
  );

  forPerson(
    {
      method: "post",
      path: "/api/v1/private-space",
      name: "openPrivateSpace",
      body: openPrivateSpace,
      answer: home,
    },
    (person, { body }) =>
      asPerson(web, person.id, async (db) => {
        const homeId = await privateSpace(db, person.id, body.timeZone);
        return (await homesOf(db, person.id, homeId))[0]!;
      }),
  );

  atHome(
    {
      method: "patch",
      path: "",
      name: "changeHome",
      params: inHome,
      body: changeHome,
      answer: home,
      refuses: ["not_allowed", "stale"],
    },
    async ({ db, person, home: { id: homeId, role } }, { body: { version, ...values } }) => {
      if (role !== "owner") throw new Refusal("not_allowed");
      const [row] = await db.select().from(households).where(eq(households.id, homeId)).for("update");
      const changes = changesOf(sameVersion(row, version), values);
      if (changes) await lives(db.update(households).set(changes).where(eq(households.id, homeId)));
      return (await homesOf(db, person.id, homeId))[0]!;
    },
  );

  atHome(
    {
      method: "get",
      path: "/members",
      name: "listMembers",
      programs: true,
      params: inHome,
      answer: listOf(member),
    },
    async ({ db, home: { id: homeId } }) => {
      const rows = await db
        .select({
          personId: memberships.personId,
          name: people.name,
          role: memberships.role,
          approvedAt: memberships.approvedAt,
          leftAt: memberships.leftAt,
          wasHomeUntil: memberships.wasHomeUntil,
        })
        .from(memberships)
        .innerJoin(people, eq(people.id, memberships.personId))
        .where(
          and(
            eq(memberships.householdId, homeId),
            // Who left stays in the list, because old payments name them. Who never came in does not.
            or(isNull(memberships.leftAt), isNotNull(memberships.wasHomeUntil)),
          ),
        )
        .orderBy(asc(memberships.joinedAt), asc(memberships.personId));
      return {
        items: rows.map(({ approvedAt, leftAt, wasHomeUntil, ...row }) => ({
          ...row,
          livedHere: wasHomeUntil !== null,
          state: leftAt ? ("left" as const) : approvedAt ? ("at_home" as const) : ("waiting" as const),
        })),
      };
    },
  );
}

async function lives(work: PromiseLike<unknown>): Promise<void> {
  try {
    await work;
  } catch (error) {
    const { code, constraint } = ((error as Error).cause ?? error) as { code?: string; constraint?: string };
    if (code === "42501") throw new Refusal("not_allowed");
    if (constraint === "successor_lives_here")
      throw new Refusal("invalid", { fields: [{ path: "successorId", code: "not_an_option" }] });
    throw error;
  }
}

/** The place for "Hanya saya", a home of one. It is made when somebody first needs it, in the zone where they are. */
export async function privateSpace(
  db: Db,
  personId: string,
  timeZone: z.output<typeof home>["timeZone"],
): Promise<string> {
  const [found] = await db
    .select({ id: households.id })
    .from(households)
    .where(eq(households.personalOf, personId));
  if (found) return found.id;
  const { rows } = await db.execute<{ id: string }>(sql`select app.personal_space() as id`);
  const homeId = id.parse(rows[0]?.id);
  await db.update(households).set({ timeZone }).where(eq(households.id, homeId));
  return homeId;
}

/** Counts the homes where they still wait too, or a yes could come later and make it too many. */
export async function mustFitOneMore(db: Db, personId: string): Promise<void> {
  const waiting = await db.execute(sql`select from app.waiting_homes()`);
  const homes = (await homesOf(db, personId)).filter(({ personal }) => !personal);
  if (homes.length + (waiting.rowCount ?? 0) >= limits.homes)
    throw new Refusal("full", { params: { most: limits.homes } });
}

type Named = { id: string; name: string };

export async function homesOf(db: Db, personId: string, homeId?: string): Promise<z.input<typeof home>[]> {
  const rows = await db
    .select({
      id: households.id,
      personalOf: households.personalOf,
      name: households.name,
      timeZone: households.timeZone,
      role: memberships.role,
      muted: memberships.muted,
      successorId: households.successorId,
      version: households.version,
      eraseAfter: households.eraseAfter,
    })
    .from(households)
    .innerJoin(memberships, eq(memberships.householdId, households.id))
    .where(
      and(
        eq(memberships.personId, personId),
        isNotNull(memberships.approvedAt),
        isNull(memberships.leftAt),
        homeId ? eq(households.id, homeId) : undefined,
      ),
    )
    // The first one is shown until somebody chooses, so a home that they just joined comes last.
    .orderBy(asc(memberships.joinedAt), asc(households.id));
  return rows.map(({ personalOf, eraseAfter, ...row }) => ({
    ...row,
    personal: personalOf !== null,
    erasedOn: eraseAfter?.toISOString() ?? null,
  }));
}
