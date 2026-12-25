import { binItem, id, limits, listOf, versionOnly } from "@app/contract";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { entries, files, schedules, things } from "../db/tables.ts";
import { Refusal } from "../http/refusal.ts";
import { type HomeCommands, inHome } from "./at-home.ts";
import { sameVersion } from "./rows.ts";

const binDays = 30;
const inBin = inHome.extend({ id });
const versioned = [
  [things, "things", "Thing"],
  [schedules, "schedules", "Schedule"],
  [entries, "entries", "Entry"],
] as const;

type Kept = typeof things | typeof schedules | typeof entries | typeof files;
/** Somebody who erased it, or left it there for 30 days, was told that it is gone. */
export const isKept = (table: Kept) => sql`${table.deletedAt} > now() - make_interval(days => ${binDays})`;

/** The bin. The database writes down when, and the worker empties it after 30 days. */
export function binCommands(atHome: HomeCommands) {
  for (const [table, path, name] of versioned) {
    for (const away of [true, false]) {
      atHome(
        {
          method: "post",
          path: `/${path}/{id}/${away ? "delete" : "restore"}`,
          name: `${away ? "delete" : "restore"}${name}`,
          params: inBin,
          body: versionOnly,
          refuses: ["stale"],
        },
        async ({ db, home }, { params, body }) => {
          const here = and(
            eq(table.id, params.id),
            eq(table.householdId, home.id),
            away ? isNull(table.deletedAt) : isKept(table),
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
  // A file never changes, so there is no version that could be old.
  for (const away of [true, false]) {
    atHome(
      {
        method: "post",
        path: `/files/{id}/${away ? "delete" : "restore"}`,
        name: away ? "deleteFile" : "restoreFile",
        params: inBin,
      },
      async ({ db, home }, { params }) => {
        const changed = await db
          .update(files)
          .set({ deletedAt: away ? new Date() : null })
          .where(
            and(
              eq(files.id, params.id),
              eq(files.householdId, home.id),
              eq(files.status, "ready"),
              away ? isNull(files.deletedAt) : isKept(files),
            ),
          )
          .returning({ id: files.id });
        if (changed.length === 0) throw new Refusal("not_found");
      },
    );
  }

  for (const [table, path, name] of [...versioned, [files, "files", "File"] as const]) {
    // At once and for good. Nobody can bring it back, so only an owner can do it.
    atHome(
      {
        method: "post",
        path: `/${path}/{id}/erase`,
        name: `erase${name}`,
        params: inBin,
        refuses: ["not_allowed"],
      },
      async ({ db, home }, { params }) => {
        const [found] = await db
          .select({ id: table.id })
          .from(table)
          .where(and(eq(table.id, params.id), eq(table.householdId, home.id), isKept(table)));
        if (!found) throw new Refusal("not_found");
        const { rows } = await db.execute<{ erased: boolean }>(
          sql`select app.empty_bin(${params.id}) as erased`,
        );
        if (!rows[0]!.erased) throw new Refusal("not_allowed");
      },
    );
  }

  atHome(
    { method: "get", path: "/bin", name: "listBin", params: inHome, answer: listOf(binItem) },
    async ({ db, home }) => {
      const thing = { id: things.id, name: things.name };
      const most = limits.pageSizeMax;
      const allThings = await db
        .select({
          id: things.id,
          name: things.name,
          version: things.version,
          deletedAt: things.deletedAt,
          thing,
        })
        .from(things)
        .where(and(eq(things.householdId, home.id), isKept(things)))
        .orderBy(desc(things.deletedAt))
        .limit(most);
      const allSchedules = await db
        .select({
          id: schedules.id,
          name: schedules.title,
          version: schedules.version,
          deletedAt: schedules.deletedAt,
          thing,
        })
        .from(schedules)
        .innerJoin(things, eq(things.id, schedules.thingId))
        .where(and(eq(schedules.householdId, home.id), isKept(schedules), isNull(things.deletedAt)))
        .orderBy(desc(schedules.deletedAt))
        .limit(most);
      const allEntries = await db
        .select({
          id: entries.id,
          version: entries.version,
          deletedAt: entries.deletedAt,
          entry: { kind: entries.kind, happenedOn: entries.happenedOn, amountIdr: entries.amountIdr },
          thing,
        })
        .from(entries)
        .innerJoin(things, eq(things.id, entries.thingId))
        .where(and(eq(entries.householdId, home.id), isKept(entries), isNull(things.deletedAt)))
        .orderBy(desc(entries.deletedAt))
        .limit(most);
      const allFiles = await db
        .select({ id: files.id, name: files.name, deletedAt: files.deletedAt, thing })
        .from(files)
        .leftJoin(entries, eq(entries.id, files.entryId))
        .innerJoin(things, sql`${things.id} = coalesce(${files.thingId}, ${entries.thingId})`)
        .where(
          and(
            eq(files.householdId, home.id),
            // What was refused was never a proof.
            eq(files.status, "ready"),
            isKept(files),
            isNull(entries.deletedAt),
            isNull(things.deletedAt),
          ),
        )
        .orderBy(desc(files.deletedAt))
        .limit(most);
      const items = [
        ...allThings.map((row) => ({ ...row, type: "things" as const, entry: null })),
        ...allSchedules.map((row) => ({ ...row, type: "schedules" as const, entry: null })),
        ...allEntries.map((row) => ({ ...row, type: "entries" as const, name: null })),
        ...allFiles.map((row) => ({ ...row, type: "files" as const, version: null, entry: null })),
      ]
        .map(({ deletedAt, ...item }) => ({ ...item, when: deletedAt!.getTime() }))
        .toSorted((a, b) => b.when - a.when)
        .slice(0, most);
      return {
        items: items.map(({ when, ...item }) => ({
          ...item,
          deletedAt: new Date(when).toISOString(),
          goneAt: new Date(when + binDays * 24 * 60 * 60 * 1000).toISOString(),
        })),
      };
    },
  );
}
