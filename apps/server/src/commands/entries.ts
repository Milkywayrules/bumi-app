import {
  addEntry,
  changeEntry,
  type EntryContent,
  entry,
  entryContent,
  entryQuery,
  id,
  limits,
  localDate,
  page,
  read,
} from "@app/contract";
import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { z } from "zod";
import { entries, files, things } from "../db/tables.ts";
import { toFile } from "../files/row.ts";
import { Refusal } from "../http/refusal.ts";
import {
  type AtHome,
  type HomeCommands,
  inHome,
  mentioned,
  mustFit,
  mustLiveHere,
  notInBin,
  sameVersion,
  thingRow,
} from "./at-home.ts";

export type EntryRow = typeof entries.$inferSelect;
const inEntry = inHome.extend({ entryId: id });

export function entriesCommands(atHome: HomeCommands) {
  atHome(
    {
      method: "get",
      path: "/entries",
      name: "listEntries",
      programs: true,
      params: inHome,
      search: entryQuery,
      answer: page(entry),
    },
    async (at, { search: { after, limit, thingId } }) => {
      const { db, home } = at;
      const from = after === undefined ? null : placeOf(after);
      const rows = await db
        .select({ entry: entries })
        .from(entries)
        .innerJoin(things, eq(things.id, entries.thingId))
        .where(
          and(
            eq(entries.householdId, home.id),
            isNull(entries.deletedAt),
            isNull(things.deletedAt),
            thingId ? eq(entries.thingId, thingId) : undefined,
            from ? sql`(${entries.happenedOn}, ${entries.id}) < (${from.day}, ${from.id})` : undefined,
          ),
        )
        .orderBy(desc(entries.happenedOn), desc(entries.id))
        .limit(limit + 1);
      const items = rows.slice(0, limit).map((row) => row.entry);
      const last = items.at(-1);
      return {
        items: await toEntries(at, items),
        next: last && rows.length > limit ? `${last.happenedOn}_${last.id}` : null,
      };
    },
  );

  atHome(
    {
      method: "post",
      path: "/entries",
      name: "addEntry",
      programs: true,
      params: inHome,
      body: addEntry,
      answer: entry,
      refuses: ["full"],
    },
    async (at, { body: { clientId, thingId, content } }) => {
      await thingRow(at, thingId);
      return toEntry(at, await saveEntry(at, { clientId, thingId, occurrenceId: null, content }));
    },
  );

  atHome(
    {
      method: "patch",
      path: "/entries/{entryId}",
      name: "changeEntry",
      programs: true,
      params: inEntry,
      body: changeEntry,
      answer: entry,
      refuses: ["stale"],
    },
    async (at, { params: { entryId }, body: { version, content } }) => {
      const { db, home } = at;
      const [found] = await db
        .select()
        .from(entries)
        .where(
          and(
            eq(entries.id, entryId),
            eq(entries.householdId, home.id),
            isNull(entries.deletedAt),
            notInBin(db, entries.thingId),
          ),
        )
        .for("update");
      const row = sameVersion(found, version);
      const changes = mentioned(content);
      const before = contentOf(row);
      const after = read(entryContent, { ...before, ...changes });
      if (!after.ok) {
        const fields = after.fields.map(({ path, code }) => ({
          path: path ? `content.${path}` : "content",
          code,
        }));
        throw new Refusal("invalid", { fields });
      }
      const { kind: _, ...columns } = columnsOf(after.value);
      if (JSON.stringify(columnsOf(after.value)) === JSON.stringify(columnsOf(before)))
        return toEntry(at, row);
      if (columns.paidBy !== row.paidBy) await mustLiveHere(at, { "content.paidBy": columns.paidBy }, "ever");
      const [saved] = await db.update(entries).set(columns).where(eq(entries.id, row.id)).returning();
      return toEntry(at, saved!);
    },
  );
}

/** Where the next page begins: the last day and id of this one. */
export function placeOf(after: string): { day: string; id: string } {
  const [day, last] = after.split("_");
  if (!localDate.safeParse(day).success || !id.safeParse(last).success)
    throw new Refusal("invalid", { fields: [{ path: "after", code: "wrong_format" }] });
  return { day: day!, id: last! };
}

/** Adds an entry. The second time it gives back the first one. */
export async function saveEntry(
  at: AtHome,
  {
    clientId,
    thingId,
    occurrenceId,
    content,
  }: { clientId: string; thingId: string; occurrenceId: string | null; content: EntryContent },
  pathOfPayer = "content.paidBy",
): Promise<EntryRow> {
  const { db, home } = at;
  const columns = columnsOf(content);
  await mustLiveHere(at, { [pathOfPayer]: columns.paidBy }, "ever");
  const [added] = await db
    .insert(entries)
    .values({ ...columns, clientId, thingId, occurrenceId, householdId: home.id })
    .onConflictDoNothing({ target: [entries.householdId, entries.clientId] })
    .returning();
  if (!added) {
    const before = await entryOfClient(at, clientId);
    // It is in the bin, where a program does not see it.
    if (!before) throw new Refusal("not_found");
    return before;
  }
  await mustFit(at, entries, limits.entries);
  return added;
}

export async function entryOfClient({ db, home }: AtHome, clientId: string): Promise<EntryRow | undefined> {
  const [row] = await db
    .select()
    .from(entries)
    .where(and(eq(entries.householdId, home.id), eq(entries.clientId, clientId)));
  return row;
}

function columnsOf(content: EntryContent) {
  const { kind, happenedOn, note } = content;
  const kwh = "kwhMilli" in content ? content.kwhMilli : null;
  const litres = "litreMilli" in content ? content.litreMilli : null;
  return {
    kind,
    happenedOn,
    note,
    amountIdr: "amountIdr" in content ? content.amountIdr : null,
    paidBy: "paidBy" in content ? content.paidBy : null,
    quantityMilli: kwh ?? litres,
    quantityUnit: kwh !== null ? ("kwh" as const) : litres !== null ? ("litre" as const) : null,
    fullTank: "fullTank" in content ? content.fullTank : null,
    odometerKm: "odometerKm" in content ? content.odometerKm : null,
  };
}

function contentOf(row: EntryRow): EntryContent {
  const { kind, happenedOn, note, amountIdr, paidBy, quantityMilli, fullTank, odometerKm } = row;
  const always = { happenedOn, note };
  switch (kind) {
    case "payment":
      return entryContent.parse({ kind, ...always, amountIdr, paidBy, kwhMilli: quantityMilli });
    case "fuel":
      return entryContent.parse({
        kind,
        ...always,
        amountIdr,
        paidBy,
        litreMilli: quantityMilli,
        fullTank,
        odometerKm,
      });
    case "service":
      return entryContent.parse({ kind, ...always, amountIdr, paidBy, odometerKm });
    case "odometer":
      return entryContent.parse({ kind, ...always, odometerKm });
    case "note":
      return entryContent.parse({ kind, ...always });
  }
}

export async function toEntries({ db, person }: AtHome, rows: EntryRow[]): Promise<z.input<typeof entry>[]> {
  if (rows.length === 0) return [];
  // A program gets no proofs, not even their names.
  const proofs = person.program
    ? []
    : await db
        .select()
        .from(files)
        .where(
          and(
            eq(files.status, "ready"),
            inArray(
              files.entryId,
              rows.map((row) => row.id),
            ),
            isNull(files.deletedAt),
          ),
        )
        .orderBy(files.id);
  return rows.map((row) => ({
    id: row.id,
    thingId: row.thingId,
    dateId: row.occurrenceId,
    content: contentOf(row),
    createdBy: row.createdBy,
    files: proofs.filter((proof) => proof.entryId === row.id).map(toFile),
    version: row.version,
    createdAt: row.createdAt.toISOString(),
  }));
}

export const toEntry = async (at: AtHome, row: EntryRow) => (await toEntries(at, [row]))[0]!;
