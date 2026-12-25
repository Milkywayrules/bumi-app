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
const line = (type: Type | "household" | "account") =>
  sql`jsonb_build_object('type', ${type}::text, 'id', t.id)`;
const tableOf = (type: Type) => sql`app.${sql.identifier(type)}`;

/** Thrown away 30 days ago, or erased by an owner, which is `-infinity`. */
const isOver = sql`t.deleted_at < now() - interval '30 days'`;

/**
 * Erases the homes whose 30 days are over, in the same two steps as `emptyBins`. Whoever asked for a copy before
 * the end still gets it, so those are made first.
 */
export async function eraseHomes(pool: Pool, storage: FileStorage, stopped?: AbortSignal): Promise<void> {
  const db = drizzle(pool);
  // A command that still ran while somebody ended their account can have made a home, and a restored backup can
  // bring one back. Nobody could ever open or close it.
  await db.execute(sql`
    update app.household h set deleted_at = coalesce(h.deleted_at, now()), erase_after = '-infinity'
    from app.person p left join app.person_setting s on s.person_id = p.id
    where p.id = h.personal_of and (h.erase_after is null or h.erase_after > now())
      and (p.erased_at is not null or s.erase_requested_at is not null)
  `);
  await db.execute(sql`
    update app.household h set deleted_at = coalesce(h.deleted_at, now()), erase_after = now() + interval '30 days'
    where h.erase_after is null and h.personal_of is null and not exists (select from app.membership m
      where m.household_id = h.id and m.approved_at is not null and m.left_at is null)
  `);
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
      and not exists (select from app.export e join app.person_setting s on s.person_id = e.person_id
        where e.household_id = t.id and e.status = 'waiting' and e.expires_at > now() and s.erase_requested_at is null)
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
 * Erases the accounts that somebody ended, once the backups know. Each step can run twice. The private space goes
 * with `eraseHomes`, so an account waits for that.
 */
export async function eraseAccounts(pool: Pool, storage: FileStorage, stopped?: AbortSignal): Promise<void> {
  const db = drizzle(pool);
  // The command does this at once. It can have broken there, and after a restore the user is back.
  await db.execute(sql`
    delete from auth."user" u using app.person_setting s where s.person_id = u.id and s.erase_requested_at is not null
  `);
  await db.execute(sql`
    insert into app.journal (kind, object)
    select 'erase', ${line("account")} from (select person_id as id from app.person_setting where erase_requested_at is not null) t
    where not exists (select from app.journal j where j.kind = 'erase' and j.object = ${line("account")})
  `);
  const { rows } = await db.execute<{ id: string }>(sql`
    select t.id from (select person_id as id from app.person_setting where erase_requested_at is not null) t
    join app.journal j on j.kind = 'erase' and j.object = ${line("account")}
    where j.copied_at is not null and not exists (select from app.household h where h.personal_of = t.id)
    limit 1000
  `);
  for (const { id } of rows) {
    if (stopped?.aborted) return;
    try {
      await eraseAccount(db, storage, id);
    } catch (error) {
      log("an ended account stays", errorKind(error));
    }
  }
}

async function eraseAccount(db: NodePgDatabase, storage: FileStorage, id: string): Promise<void> {
  const { rows } = await db.execute<{ id: string; key: string | null }>(
    sql`select id, storage_key as key from app.export where person_id = ${id}`,
  );
  for (const copy of rows) {
    if (copy.key) await storage.remove(copy.key);
    await db.execute(sql`delete from app.export where id = ${copy.id}`);
  }
  await db.transaction(async (tx) => {
    // A command that was still running can have made one.
    await tx.execute(
      sql`update app.membership set left_at = now() where person_id = ${id} and left_at is null`,
    );
    await tx.execute(sql`delete from app.telegram_link where person_id = ${id}`);
    await tx.execute(sql`delete from app.channel where person_id = ${id}`);
    await tx.execute(sql`delete from app.delivery where person_id = ${id}`);
    // What the program called itself, such as the name of a laptop.
    await tx.execute(sql`update app.ai_connection set client_name = '' where person_id = ${id}`);
    await tx.execute(sql`delete from app.consent where person_id = ${id}`);
    // The row stays without a name, because old payments of others point to it.
    await tx.execute(sql`update app.person set name = null, erased_at = now() where id = ${id}`);
    // Last, because its mark stops everything that is still open.
    await tx.execute(sql`delete from app.person_setting where person_id = ${id}`);
  });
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
