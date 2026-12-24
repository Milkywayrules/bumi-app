import {
  addThing,
  archiveThing,
  changeThing,
  id,
  page,
  pageQuery,
  thing,
  versionOnly,
  wholeThing,
} from "@app/contract";
import { and, asc, eq, gt, isNotNull, isNull } from "drizzle-orm";
import type { z } from "zod";
import { entries, schedules, things } from "../db/tables.ts";
import {
  type AtHome,
  type HomeCommands,
  inHome,
  mentioned,
  sameVersion,
  thingRow,
  type ThingRow,
} from "./at-home.ts";
import { saveSchedule, schedulesOf, toSchedule } from "./schedules.ts";

const inThing = inHome.extend({ thingId: id });

export function thingsCommands(atHome: HomeCommands) {
  atHome(
    {
      method: "get",
      path: "/things",
      name: "listThings",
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
    { method: "post", path: "/things", name: "addThing", params: inHome, body: addThing, answer: wholeThing },
    async (at, { body: { schedules: first, ...values } }) => {
      const { db, home } = at;
      const [added] = await db
        .insert(things)
        .values({ ...values, householdId: home.id })
        .onConflictDoNothing({ target: [things.householdId, things.clientId] })
        .returning();
      if (added) for (const one of first) await saveSchedule(at, added.id, one);
      const [row] = added
        ? [added]
        : await db
            .select()
            .from(things)
            .where(and(eq(things.householdId, home.id), eq(things.clientId, values.clientId)));
      return whole(at, row!);
    },
  );

  atHome(
    { method: "get", path: "/things/{thingId}", name: "getThing", params: inThing, answer: wholeThing },
    async (at, { params }) => whole(at, await thingRow(at, params.thingId)),
  );

  atHome(
    {
      method: "patch",
      path: "/things/{thingId}",
      name: "changeThing",
      params: inThing,
      body: changeThing,
      answer: thing,
      refuses: ["stale"],
    },
    async (at, { params, body: { version, ...values } }) => {
      const row = sameVersion(await thingRow(at, params.thingId), version);
      return toThing(await save(at, row, mentioned(values)));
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
      const row = sameVersion(await thingRow(at, params.thingId), version);
      const same = archived === (row.archivedAt !== null);
      return toThing(await save(at, row, same ? null : { archivedAt: archived ? new Date() : null }));
    },
  );

  // The bin. The database writes down when, and the worker empties it after 30 days.
  for (const [table, path, name] of [
    [things, "things", "Thing"],
    [schedules, "schedules", "Schedule"],
    [entries, "entries", "Entry"],
  ] as const) {
    for (const away of [true, false]) {
      atHome(
        {
          method: "post",
          path: `/${path}/{id}/${away ? "delete" : "restore"}`,
          name: `${away ? "delete" : "restore"}${name}`,
          params: inHome.extend({ id }),
          body: versionOnly,
          refuses: ["stale"],
        },
        async ({ db, home }, { params, body }) => {
          const here = and(
            eq(table.id, params.id),
            eq(table.householdId, home.id),
            away ? isNull(table.deletedAt) : isNotNull(table.deletedAt),
          );
          const [row] = await db.select({ version: table.version }).from(table).where(here).for("update");
          sameVersion(row, body.version);
          await db
            .update(table)
            .set({ deletedAt: away ? new Date() : null })
            .where(here);
        },
      );
    }
  }
}

async function save({ db }: AtHome, row: ThingRow, changes: Partial<ThingRow> | null): Promise<ThingRow> {
  if (!changes) return row;
  const [saved] = await db.update(things).set(changes).where(eq(things.id, row.id)).returning();
  return saved!;
}

const toThing = (row: ThingRow): z.input<typeof thing> => ({
  ...row,
  createdAt: row.createdAt.toISOString(),
  archivedAt: row.archivedAt?.toISOString() ?? null,
});

const whole = async ({ db }: AtHome, row: ThingRow): Promise<z.input<typeof wholeThing>> => ({
  ...toThing(row),
  schedules: (await schedulesOf(db, row.id)).map(toSchedule),
});
