import {
  addThing,
  archiveThing,
  changeThing,
  id,
  limits,
  page,
  pageQuery,
  thing,
  type Thing,
  wholeThing,
} from "@app/contract";
import { and, asc, eq, gt, isNull } from "drizzle-orm";
import type { z } from "zod";
import { things } from "../db/tables.ts";
import { type AtHome, type HomeCommands, inHome } from "./at-home.ts";
import { changesOf, mustFit, sameVersion, thingRow, type ThingRow } from "./rows.ts";
import { Refusal } from "../http/refusal.ts";
import { saveSchedule, schedulesOf, toSchedule } from "./schedules.ts";

const inThing = inHome.extend({ thingId: id });

export function thingsCommands(atHome: HomeCommands) {
  atHome(
    {
      method: "get",
      path: "/things",
      name: "listThings",
      programs: true,
      params: inHome,
      search: pageQuery.extend({ after: id.optional() }),
      answer: page(thing),
    },
    async ({ db, home }, { search: { after, limit } }) => {
      const rows = await db
        .select()
        .from(things)
        .where(
          and(
            eq(things.householdId, home.id),
            isNull(things.deletedAt),
            after ? gt(things.id, after) : undefined,
          ),
        )
        .orderBy(asc(things.id))
        .limit(limit + 1);
      const items = rows.slice(0, limit);
      return { items: items.map(toThing), next: rows.length > limit ? items.at(-1)!.id : null };
    },
  );

  atHome(
    {
      method: "post",
      path: "/things",
      name: "addThing",
      programs: true,
      params: inHome,
      body: addThing,
      answer: wholeThing,
      refuses: ["full"],
    },
    async (at, { body: { schedules: first, ...values } }) => {
      const { db, home } = at;
      // Otherwise the second one would count as a repeat of the first, and be lost.
      if (new Set(first.map((one) => one.clientId)).size < first.length)
        throw new Refusal("invalid", { fields: [{ path: "schedules", code: "not_an_option" }] });
      const [added] = await db
        .insert(things)
        .values({ ...values, householdId: home.id })
        .onConflictDoNothing({ target: [things.householdId, things.clientId] })
        .returning();
      if (added) {
        await mustFit(at, things, limits.things);
        for (const [i, one] of first.entries()) await saveSchedule(at, added.id, one, `schedules.${i}.`);
      }
      const [row] = added
        ? [added]
        : await db
            .select()
            .from(things)
            .where(and(eq(things.householdId, home.id), eq(things.clientId, values.clientId)));
      // It is in the bin, where a program does not see it.
      if (!row) throw new Refusal("not_found");
      return whole(at, row);
    },
  );

  atHome(
    {
      method: "get",
      path: "/things/{thingId}",
      name: "getThing",
      programs: true,
      params: inThing,
      answer: wholeThing,
    },
    async (at, { params }) => whole(at, await thingRow(at, params.thingId)),
  );

  atHome(
    {
      method: "patch",
      path: "/things/{thingId}",
      name: "changeThing",
      programs: true,
      params: inThing,
      body: changeThing,
      answer: thing,
      refuses: ["stale"],
    },
    async (at, { params, body: { version, details, ...values } }) => {
      const row = sameVersion(await thingRow(at, params.thingId, true), version);
      const known = { ...row, details: detailsOf(row) };
      const wanted = { ...values, ...(details && { details: { ...known.details, ...details } }) };
      return toThing(await save(at, row, changesOf(known, wanted)));
    },
  );

  atHome(
    {
      method: "post",
      path: "/things/{thingId}/archive",
      name: "archiveThing",
      params: inThing,
      body: archiveThing,
      answer: thing,
      refuses: ["stale"],
    },
    async (at, { params, body: { version, archived } }) => {
      const row = sameVersion(await thingRow(at, params.thingId, true), version);
      const same = archived === (row.archivedAt !== null);
      return toThing(await save(at, row, same ? null : { archivedAt: archived ? new Date() : null }));
    },
  );
}

async function save({ db }: AtHome, row: ThingRow, changes: Partial<ThingRow> | null): Promise<ThingRow> {
  if (!changes) return row;
  const [saved] = await db.update(things).set(changes).where(eq(things.id, row.id)).returning();
  return saved!;
}

/** The database has none for a thing from before there were any, or for a copy. */
const detailsOf = (row: ThingRow): Thing["details"] => ({
  plate: null,
  province: null,
  brand: null,
  room: null,
  boughtOn: null,
  ...(row.details as Partial<Thing["details"]>),
});

const toThing = (row: ThingRow): z.input<typeof thing> => ({
  ...row,
  details: detailsOf(row),
  createdAt: row.createdAt.toISOString(),
  archivedAt: row.archivedAt?.toISOString() ?? null,
});

const whole = async ({ db }: AtHome, row: ThingRow): Promise<z.input<typeof wholeThing>> => ({
  ...toThing(row),
  schedules: (await schedulesOf(db, row.id)).map(toSchedule),
});
