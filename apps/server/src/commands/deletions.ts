import {
  askDeletion,
  askedDeletion,
  type askDeletion as Asked,
  type deletable,
  type DeletionItem,
  deletionRequest,
  id,
  limits,
} from "@app/contract";
import { and, eq, getTableColumns, isNull, sql } from "drizzle-orm";
import type { z } from "zod";
import { aiConnections, deletionRequests, entries, schedules, things } from "../db/tables.ts";
import { Refusal } from "../http/refusal.ts";
import type { MustBeFresh } from "./sign-in.ts";
import { type AtHome, type HomeCommands, inHome, notInBin, sameVersion } from "./at-home.ts";

type Target = z.output<typeof Asked>["targets"][number];
const tables = { things, schedules, entries } satisfies Record<(typeof deletable)[number], unknown>;

/** The row of something that is not in the bin yet, also not with its thing. */
async function find({ db, home }: AtHome, { type, id: wanted }: Target, hold: boolean) {
  const table = tables[type];
  const found = db
    .select({ version: table.version })
    .from(table)
    .where(
      and(
        eq(table.id, wanted),
        eq(table.householdId, home.id),
        isNull(table.deletedAt),
        type === "things" ? undefined : notInBin(db, tables[type].thingId),
      ),
    );
  const [row] = await (hold ? found.for("update") : found);
  return row;
}

/** What it is, in words from the database. */
async function show({ db }: AtHome, { type, id: wanted }: Target): Promise<DeletionItem> {
  const thing = { id: things.id, name: things.name, kind: things.kind };
  const nothing = { title: null, entry: null, schedules: 0, entries: 0 };
  if (type === "things") {
    const [row] = await db.select(thing).from(things).where(eq(things.id, wanted));
    const inIt = async (table: typeof schedules | typeof entries) =>
      db.$count(table, and(eq(table.thingId, wanted), isNull(table.deletedAt)));
    return {
      ...nothing,
      type,
      id: wanted,
      thing: row!,
      schedules: await inIt(schedules),
      entries: await inIt(entries),
    };
  }
  if (type === "schedules") {
    const [row] = await db
      .select({ thing, title: schedules.title })
      .from(schedules)
      .innerJoin(things, eq(things.id, schedules.thingId))
      .where(eq(schedules.id, wanted));
    return { ...nothing, ...row!, type, id: wanted };
  }
  const [row] = await db
    .select({
      thing,
      entry: {
        kind: entries.kind,
        happenedOn: entries.happenedOn,
        amountIdr: entries.amountIdr,
        note: entries.note,
      },
    })
    .from(entries)
    .innerJoin(things, eq(things.id, entries.thingId))
    .where(eq(entries.id, wanted));
  return { ...nothing, ...row!, type, id: wanted };
}

/** The request as it is now. While it waits, everything in it has to be as the program saw it. */
async function open(at: AtHome, requestId: string, hold = false) {
  const { db, home } = at;
  const read = () =>
    db
      // By the clock of the database, because its rules look at the same time.
      .select({
        ...getTableColumns(deletionRequests),
        isOver: sql<boolean>`${deletionRequests.expiresAt} <= now()`,
      })
      .from(deletionRequests)
      .where(and(eq(deletionRequests.id, requestId), eq(deletionRequests.householdId, home.id)));
  // The database lets nobody hold a request that is decided or over, so the second look is without a hold.
  const [row] = [...(hold ? await read().for("update") : []), ...(await read())];
  if (!row) throw new Refusal("not_found");
  // Always in the same order, so that two requests for the same things cannot block each other.
  const targets = (row.targets as Target[]).toSorted((a, b) => (a.id < b.id ? -1 : 1));
  let { status }: { status: z.output<typeof deletionRequest>["status"] } = row;
  if (status === "waiting" && row.isOver) status = "expired";
  if (status === "waiting")
    for (const target of targets)
      if ((await find(at, target, hold))?.version !== target.version) status = "outdated";
  return { row, targets, status };
}

async function shown(at: AtHome, { row, targets, status }: Awaited<ReturnType<typeof open>>) {
  const [program] = await at.db
    .select({ personId: aiConnections.personId, kind: aiConnections.via, name: aiConnections.clientName })
    .from(aiConnections)
    .where(eq(aiConnections.id, row.connectionId));
  const items: DeletionItem[] = [];
  if (status === "waiting") for (const target of targets) items.push(await show(at, target));
  return {
    id: row.id,
    status,
    expiresAt: row.expiresAt.toISOString(),
    program: program ?? null,
    reason: row.reason,
    items,
  };
}

/**
 * A program can only ask. It reads text that others wrote, and such a text can tell it to delete something
 * and that the person agreed. So the yes comes from a page that no key opens.
 */
export function deletionsCommands(atHome: HomeCommands, publicUrl: string, mustBeFresh: MustBeFresh) {
  atHome(
    {
      method: "post",
      path: "/deletion-requests",
      name: "askDeletion",
      programs: true,
      params: inHome,
      body: askDeletion,
      answer: askedDeletion,
      refuses: ["not_allowed", "stale"],
    },
    async (at, { body: { clientId, targets, reason } }) => {
      const { db, home, person } = at;
      // A person deletes on the page of the thing.
      if (!person.program) throw new Refusal("not_allowed");
      if (new Set(targets.map((one) => one.id)).size < targets.length)
        throw new Refusal("invalid", { fields: [{ path: "targets", code: "not_an_option" }] });
      const mine = and(eq(deletionRequests.id, clientId), eq(deletionRequests.householdId, home.id));
      const known = async () => (await db.select().from(deletionRequests).where(mine))[0];
      let row = await known();
      if (!row) {
        for (const target of targets) sameVersion(await find(at, target, false), target.version);
        await db
          .insert(deletionRequests)
          .values({
            id: clientId,
            householdId: home.id,
            connectionId: person.program.connectionId,
            targets,
            reason: reason ?? null,
          })
          .onConflictDoNothing({ target: deletionRequests.id });
        row = await known();
      }
      // The id belongs to somebody else's request.
      if (!row) throw new Refusal("not_found");
      return {
        id: row.id,
        url: `${publicUrl}/deletion/${home.id}/${row.id}`,
        expiresAt: row.expiresAt.toISOString(),
      };
    },
  );

  const inRequest = inHome.extend({ requestId: id });

  atHome(
    {
      method: "get",
      path: "/deletion-requests/{requestId}",
      name: "getDeletionRequest",
      params: inRequest,
      answer: deletionRequest,
    },
    async (at, { params }) => shown(at, await open(at, params.requestId)),
  );

  for (const yes of [true, false]) {
    atHome(
      {
        method: "post",
        path: `/deletion-requests/{requestId}/${yes ? "confirm" : "refuse"}`,
        name: yes ? "confirmDeletion" : "refuseDeletion",
        params: inRequest,
        answer: deletionRequest,
        ...(yes && { refuses: ["fresh_code_needed" as const] }),
      },
      async (at, { params, person }) => {
        const { db } = at;
        const found = await open(at, params.requestId, true);
        const { row, targets } = found;
        let { status } = found;
        // Whoever is second hears what happened, and so does somebody who saw an older version.
        if (status === "waiting") {
          if (yes && targets.length > limits.deletionsWithoutCode) await mustBeFresh(person);
          if (yes)
            for (const { type, id: wanted } of targets) {
              const table = tables[type];
              await db.update(table).set({ deletedAt: new Date() }).where(eq(table.id, wanted));
            }
          status = yes ? "confirmed" : "refused";
        }
        if (status !== "expired" && status !== row.status)
          await db.update(deletionRequests).set({ status }).where(eq(deletionRequests.id, row.id));
        return shown(at, { row, targets, status });
      },
    );
  }
}
