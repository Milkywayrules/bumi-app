import { type SQL, sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import type { Pool } from "pg";
import type { FileStorage } from "./files/storage.ts";
import { errorKind, log } from "./log.ts";

/** What can be in the bin, and the files that go with it. */
const filesOf = {
  file: (id: SQL) => sql`f.id = ${id}`,
  entry: (id: SQL) => sql`f.entry_id = ${id}`,
  schedule: () => sql`false`,
  thing: (id: SQL) =>
    sql`(f.thing_id = ${id} or f.entry_id in (select e.id from app.entry e where e.thing_id = ${id}))`,
};
type Type = keyof typeof filesOf;
const types = Object.keys(filesOf) as Type[];
/** What the journal says about a row of `t`. */
const line = (type: Type | "household") => sql`jsonb_build_object('type', ${type}::text, 'id', t.id)`;
const tableOf = (type: Type) => sql`app.${sql.identifier(type)}`;

/** Thrown away 30 days ago, or erased by an owner, which is `-infinity`. */
const isOver = sql`t.deleted_at < now() - interval '30 days'`;

/**
 * Erases the homes whose 30 days are over, in the same two steps as `emptyBins`. Whoever asked for a copy before
 * the end still gets it, so those are made first.
 */
export async function eraseHomes(pool: Pool, storage: FileStorage, stopped?: AbortSignal): Promise<void> {
  const db = drizzle(pool);
  await db.execute(sql`
    insert into app.journal (kind, object)
    select 'erase', ${line("household")} from app.household t
    where t.erase_after <= now() - interval '1 minute' and not exists (select from app.journal j where j.kind = 'erase' and j.object = ${line("household")})
    -- An owner can open it again in the last second. That is done within a minute, or this waits for it.
    for update of t
  `);
  const { rows } = await db.execute<{ id: string }>(sql`
    select t.id from app.household t join app.journal j on j.kind = 'erase' and j.object = ${line("household")}
    where t.erase_after <= now() and j.copied_at is not null
      and not exists (select from app.file f where f.household_id = t.id and f.status = 'waiting')
      and not exists (select from app.export e where e.household_id = t.id and e.status = 'waiting' and e.expires_at > now())
    limit 1000
  `);
  for (const { id } of rows) {
    if (stopped?.aborted) return;
    try {
      await eraseFiles(db, storage, sql`f.household_id = ${id}`);
      await db.execute(sql`delete from app.household where id = ${id} and erase_after <= now()`);
    } catch (error) {
      log("a closed home stays", errorKind(error));
    }
  }
}

/**
 * Erases what nobody can bring back any more, with its files and its history. First the journal says so, and
 * only when the backups hold that line, it happens. Otherwise a restored backup would bring it back.
 */
export async function emptyBins(pool: Pool, storage: FileStorage, stopped?: AbortSignal): Promise<void> {
  const db = drizzle(pool);
  for (const type of types) {
    await db.execute(sql`
      insert into app.journal (kind, object)
      select 'erase', ${line(type)} from ${tableOf(type)} t
      where ${isOver} and not exists (select from app.journal j where j.kind = 'erase' and j.object = ${line(type)})
    `);
  }
  for (const type of types) {
    // A file that is still on its way could arrive after we removed it. It is over within a day.
    const its = filesOf[type](sql`t.id`);
    const { rows } = await db.execute<{ id: string }>(sql`
      select t.id from ${tableOf(type)} t
      join app.journal j on j.kind = 'erase' and j.object = ${line(type)}
      where ${isOver} and j.copied_at is not null
        and not exists (select from app.file f where f.status = 'waiting' and ${its})
      limit 1000
    `);
    for (const { id } of rows) {
      if (stopped?.aborted) return;
      try {
        await erase(db, storage, type, id);
      } catch (error) {
        // The others do not wait for this one. It comes again in an hour.
        log("something in the bin stays", { type, ...errorKind(error) });
      }
    }
  }
}

async function erase(db: NodePgDatabase, storage: FileStorage, type: Type, id: string): Promise<void> {
  await eraseFiles(db, storage, filesOf[type](sql`${id}::uuid`));
  await db.execute(sql`delete from ${tableOf(type)} t where t.id = ${id} and ${isOver}`);
}

/** The stored file goes before its row, so that we never forget where one is. */
async function eraseFiles(db: NodePgDatabase, storage: FileStorage, its: SQL): Promise<void> {
  const { rows } = await db.execute<{ id: string; storage_key: string }>(
    sql`select f.id, f.storage_key from app.file f where ${its}`,
  );
  for (const file of rows) {
    await storage.remove(file.storage_key);
    await db.execute(sql`delete from app.file where id = ${file.id}`);
  }
}
