import { costs, costsQuery } from "@app/contract";
import { and, asc, desc, eq, gte, isNull, lte, sql } from "drizzle-orm";
import { entries, things } from "../db/tables.ts";
import { type HomeCommands, inHome } from "./at-home.ts";
import { isCost, knownSum, unknownCount } from "./date-list.ts";

export function costsCommands(atHome: HomeCommands) {
  atHome(
    {
      method: "get",
      path: "/costs",
      name: "getCosts",
      programs: true,
      params: inHome,
      search: costsQuery,
      answer: costs,
    },
    async ({ db, home }, { search: { by, from, to } }) => {
      const month = sql<string>`to_char(${entries.happenedOn}, 'YYYY-MM')`;
      const paid = and(
        eq(entries.householdId, home.id),
        isNull(entries.deletedAt),
        isNull(things.deletedAt),
        isCost,
        gte(entries.happenedOn, from),
        lte(entries.happenedOn, to),
      );
      const sums = { paidIdr: knownSum, unknown: unknownCount };
      if (by === "month") {
        const rows = await db
          .select({ month, ...sums })
          .from(entries)
          .innerJoin(things, eq(things.id, entries.thingId))
          .where(paid)
          .groupBy(sql`1`)
          .orderBy(sql`1`);
        return { items: rows.map((row) => ({ ...row, thing: null })) };
      }
      const rows = await db
        .select({ thing: { id: things.id, name: things.name }, ...sums })
        .from(entries)
        .innerJoin(things, eq(things.id, entries.thingId))
        .where(paid)
        .groupBy(things.id)
        .orderBy(desc(knownSum), asc(things.name), asc(things.id));
      return { items: rows.map((row) => ({ ...row, month: null })) };
    },
  );
}
